import { NextFunction, Request, Response } from 'express';
import { PoolClient } from 'pg';
import type { SchoolStatus } from '@student-care/shared-types';
import { env } from '../config/env';
import { dbManager } from '../database/connection-manager';

const TENANT_STATUS_CACHE_TTL_MS = 30_000;
const tenantStatusCache = new Map<
  string,
  { status: SchoolStatus; schemaName: string; expiresAt: number }
>();

/**
 * Clears cached tenant registry verification for a school (or all schools).
 * Call whenever a school's lifecycle status changes so suspensions take effect immediately.
 */
export function invalidateTenantStatusCache(schoolId?: string): void {
  if (schoolId) {
    tenantStatusCache.delete(schoolId);
  } else {
    tenantStatusCache.clear();
  }
}

export interface TenantContext {
  schoolId: string;
  schemaName: string;
  status?: SchoolStatus;
  withSchema<T>(fn: (client: PoolClient) => Promise<T>): Promise<T>;
}

export interface TenantContextOptions {
  /**
   * When true (default), verifies the school exists in `control.schools` and has `ACTIVE` status.
   */
  verifyRegistryStatus?: boolean;
}

interface ControlSchoolRow {
  id: string;
  status: SchoolStatus;
  schema_name: string;
}

declare global {
  namespace Express {
    interface Request {
      tenant?: TenantContext;
    }
  }
}

function createTenantError(statusCode: number, code: string, message: string): Error & {
  statusCode: number;
  code: string;
} {
  const err = new Error(message) as Error & { statusCode: number; code: string };
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

async function resolveTenant(req: Request, options: TenantContextOptions): Promise<void> {
  if (!req.auth) {
    throw createTenantError(401, 'UNAUTHORIZED', 'Authentication is required before resolving tenant context.');
  }

  if (req.auth.realm !== 'SCHOOL') {
    throw createTenantError(403, 'FORBIDDEN_REALM', 'Tenant school context requires SCHOOL authentication realm.');
  }

  const schoolId = req.auth.schoolId?.trim();
  if (!schoolId) {
    throw createTenantError(403, 'TENANT_CONTEXT_MISSING', 'Authenticated token does not contain a schoolId claim.');
  }

  // Reject any route parameter attempt to cross into another school's tenant scope.
  if (typeof req.params.schoolId === 'string' && req.params.schoolId !== schoolId) {
    throw createTenantError(403, 'FORBIDDEN_TENANT_ACCESS', 'Cross-tenant school access is forbidden.');
  }

  let schemaName: string;
  try {
    schemaName = dbManager.getSchoolSchemaName(schoolId);
  } catch {
    throw createTenantError(400, 'INVALID_SCHOOL_ID', 'Invalid school identifier in authentication context.');
  }

  let status: SchoolStatus | undefined;

  if (options.verifyRegistryStatus !== false) {
    const useCache = env.NODE_ENV !== 'test';
    const cached = useCache ? tenantStatusCache.get(schoolId) : undefined;
    if (cached && cached.expiresAt > Date.now()) {
      if (cached.schemaName !== schemaName) {
        throw createTenantError(500, 'TENANT_SCHEMA_MISMATCH', 'School registry schema configuration mismatch.');
      }
      status = cached.status;
    } else {
      const school = await dbManager.withControlSchema(async (client) => {
        const result = await client.query<ControlSchoolRow>(
          `SELECT id, status, schema_name
           FROM schools
           WHERE id = $1
           LIMIT 1`,
          [schoolId]
        );
        return result.rows[0] ?? null;
      });

      if (!school) {
        throw createTenantError(404, 'SCHOOL_NOT_FOUND', `School tenant '${schoolId}' was not found.`);
      }

      if (school.status !== 'ACTIVE') {
        tenantStatusCache.delete(schoolId);
        throw createTenantError(403, 'SCHOOL_NOT_ACTIVE', `School tenant '${schoolId}' is ${school.status}.`);
      }

      if (school.schema_name !== schemaName) {
        throw createTenantError(500, 'TENANT_SCHEMA_MISMATCH', 'School registry schema configuration mismatch.');
      }

      if (useCache) {
        tenantStatusCache.set(schoolId, {
          status: school.status,
          schemaName: school.schema_name,
          expiresAt: Date.now() + TENANT_STATUS_CACHE_TTL_MS,
        });
      }
      status = school.status;
    }
  }

  req.tenant = {
    schoolId,
    schemaName,
    status,
    withSchema: <T>(fn: (client: PoolClient) => Promise<T>): Promise<T> =>
      dbManager.withSchoolSchema(schoolId, fn),
  };
}

/**
 * Resolves and validates the tenant schema context strictly from the verified JWT (`req.auth.schoolId`),
 * attaching `req.tenant` bound to `dbManager.withSchoolSchema`.
 */
export function requireTenantContext(options: TenantContextOptions = {}) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    void resolveTenant(req, options)
      .then(() => next())
      .catch((err: unknown) => next(err));
  };
}

/**
 * Default tenant context middleware with central registry status verification enabled.
 */
export const tenantContext = requireTenantContext();

/**
 * Executes a callback inside the request's validated school schema transaction (`SET LOCAL search_path`).
 */
export function withRequestTenant<T>(
  req: Request,
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  if (!req.tenant) {
    throw createTenantError(
      500,
      'TENANT_CONTEXT_UNINITIALIZED',
      'Tenant context middleware must run before accessing tenant database.'
    );
  }
  return req.tenant.withSchema(fn);
}

