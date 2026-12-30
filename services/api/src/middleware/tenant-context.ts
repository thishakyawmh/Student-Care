import { NextFunction, Request, Response } from 'express';
import { PoolClient } from 'pg';
import type { SchoolStatus } from '@student-care/shared-types';
import { dbManager } from '../database/connection-manager';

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
      throw createTenantError(403, 'SCHOOL_NOT_ACTIVE', `School tenant '${schoolId}' is ${school.status}.`);
    }

    if (school.schema_name !== schemaName) {
      throw createTenantError(500, 'TENANT_SCHEMA_MISMATCH', 'School registry schema configuration mismatch.');
    }

    status = school.status;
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

