import { z } from 'zod';
import type {
  ProvisioningJobSummary,
  SchoolRegistryEntry,
  SchoolStatus,
} from '@student-care/shared-types';
import { dbManager } from '../../database/connection-manager';
import { invalidateTenantStatusCache } from '../../middleware/tenant-context';
import { createHttpError } from '../../utils/http';
import { hashPassword } from '../auth/token.util';
import { invalidatePlatformDashboardCache } from './platform-dashboard.service';
import {
  type ProvisionExecutionResult,
  listProvisioningJobs,
  queueAndExecuteProvisioning,
} from './provisioning.service';

export const createSchoolSchema = z.object({
  schoolId: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]{3,53}$/, 'schoolId must be 3-53 lowercase alphanumeric or underscore characters.')
    .optional(),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{3,20}$/, 'code must be 3-20 uppercase alphanumeric or hyphen characters.'),
  name: z.string().trim().min(2, 'School name is required.').max(255),
  legalEntityName: z.string().trim().max(255).optional(),
  logoUrl: z.string().trim().url().max(500).optional(),
  address: z.string().trim().max(500).optional(),
  province: z.string().trim().max(100).optional(),
  district: z.string().trim().max(100).optional(),
  contactEmail: z.string().trim().toLowerCase().email('Valid contact email is required.'),
  contactPhone: z.string().trim().min(7).max(50),
  timezone: z.string().trim().min(2).max(50).default('Asia/Colombo'),
  adminEmail: z.string().trim().toLowerCase().email('Valid primary administrator email is required.'),
  adminFullName: z.string().trim().min(2).max(255),
  adminPassword: z
    .string()
    .min(8, 'Administrator password must be at least 8 characters long.')
    .max(128, 'Administrator password must not exceed 128 characters.')
    .optional(),
  autoProvision: z.boolean().default(true),
});

export const updateSchoolAdminPasswordSchema = z.object({
  newPassword: z
    .string()
    .min(8, 'Password must be at least 8 characters long.')
    .max(128, 'Password must not exceed 128 characters.'),
  adminEmail: z.string().trim().toLowerCase().email('Valid email address is required.').optional(),
});

export const updateSchoolStatusSchema = z.object({
  status: z.enum(['PENDING_PROVISION', 'ACTIVE', 'SUSPENDED', 'MAINTENANCE', 'ARCHIVED']),
  reason: z.string().trim().max(500).optional(),
});

export const schoolListQuerySchema = z.object({
  status: z
    .enum(['PENDING_PROVISION', 'ACTIVE', 'SUSPENDED', 'MAINTENANCE', 'ARCHIVED'])
    .optional(),
  province: z.string().trim().optional(),
  search: z.string().trim().optional(),
});

export type CreateSchoolInput = z.infer<typeof createSchoolSchema>;
export type UpdateSchoolStatusInput = z.infer<typeof updateSchoolStatusSchema>;
export type UpdateSchoolAdminPasswordInput = z.infer<typeof updateSchoolAdminPasswordSchema>;
export type SchoolListFilters = z.infer<typeof schoolListQuerySchema>;

export interface SchoolRegistryDetail extends SchoolRegistryEntry {
  province?: string;
  district?: string;
  address?: string;
  principalName?: string;
  totalStudents?: number;
  totalTeachers?: number;
  totalClassrooms?: number;
}

interface SchoolRow {
  id: string;
  code: string;
  name: string;
  legal_entity_name: string | null;
  logo_url: string | null;
  address: string | null;
  province: string | null;
  district: string | null;
  contact_email: string;
  contact_phone: string;
  timezone: string;
  status: SchoolStatus;
  server_id: string | null;
  schema_name: string;
  provisioned_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(val: Date | string | null | undefined): string | undefined {
  if (!val) {
    return undefined;
  }
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function mapSchoolRow(row: SchoolRow): SchoolRegistryDetail {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    ...(row.legal_entity_name ? { legalEntityName: row.legal_entity_name } : {}),
    ...(row.logo_url ? { logoUrl: row.logo_url } : {}),
    ...(row.address ? { address: row.address } : {}),
    ...(row.province ? { province: row.province } : {}),
    ...(row.district ? { district: row.district } : {}),
    contactEmail: row.contact_email,
    contactPhone: row.contact_phone,
    timezone: row.timezone,
    status: row.status,
    ...(row.server_id ? { serverId: row.server_id } : {}),
    schemaName: row.schema_name,
    ...(row.provisioned_at ? { provisionedAt: toIso(row.provisioned_at) } : {}),
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIso(row.updated_at) ?? new Date().toISOString(),
  };
}

function deriveSchoolId(code: string, name: string): string {
  const cleanName = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28);
  const cleanCode = code
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 16);

  const combined = `sch_${cleanName || 'school'}_${cleanCode || '001'}`;
  return combined.slice(0, 53);
}

/**
 * Registers a school in `control.schools` and optionally executes immediate
 * `CREATE SCHEMA` provisioning and primary admin onboarding setup.
 */
export async function registerAndProvisionSchool(
  input: CreateSchoolInput,
  adminId: string
): Promise<{
  school: SchoolRegistryDetail;
  provisioning?: ProvisionExecutionResult;
}> {
  const schoolId = input.schoolId ?? deriveSchoolId(input.code, input.name);
  const schemaName = dbManager.getSchoolSchemaName(schoolId);

  const registeredSchool = await dbManager.withControlSchema(async (client) => {
    const duplicate = await client.query<{ id: string }>(
      `SELECT id
       FROM schools
       WHERE id = $1 OR UPPER(code) = UPPER($2)
       LIMIT 1`,
      [schoolId, input.code]
    );

    if (duplicate.rows.length > 0) {
      throw createHttpError(
        409,
        'SCHOOL_ALREADY_EXISTS',
        `A school with ID '${schoolId}' or code '${input.code}' already exists.`
      );
    }

    const serverRes = await client.query<{ id: string }>(
      `SELECT id
       FROM database_servers
       WHERE is_active = TRUE
       ORDER BY created_at ASC
       LIMIT 1`
    );
    const serverId = serverRes.rows[0]?.id ?? null;

    const insertedRes = await client.query<SchoolRow>(
      `INSERT INTO schools (
         id, code, name, legal_entity_name, logo_url, address, province, district,
         contact_email, contact_phone, timezone, status, server_id, schema_name
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8,
         $9, $10, $11, 'PENDING_PROVISION', $12, $13
       )
       RETURNING id, code, name, legal_entity_name, logo_url, address, province, district,
                 contact_email, contact_phone, timezone, status, server_id, schema_name,
                 provisioned_at, created_at, updated_at`,
      [
        schoolId,
        input.code,
        input.name,
        input.legalEntityName ?? null,
        input.logoUrl ?? null,
        input.address ?? null,
        input.province ?? null,
        input.district ?? null,
        input.contactEmail,
        input.contactPhone,
        input.timezone,
        serverId,
        schemaName,
      ]
    );

    await client.query(
      `INSERT INTO control_audit_logs (admin_id, action, target_school_id, details)
       VALUES ($1, 'SCHOOL_REGISTERED', $2, $3::jsonb)`,
      [
        adminId,
        schoolId,
        JSON.stringify({ code: input.code, schemaName, province: input.province ?? null }),
      ]
    );

    return mapSchoolRow(insertedRes.rows[0]);
  });

  if (!input.autoProvision) {
    return { school: registeredSchool };
  }

  const provisioning = await queueAndExecuteProvisioning({
    schoolId,
    adminEmail: input.adminEmail,
    adminFullName: input.adminFullName,
    adminPassword: input.adminPassword,
    createdByAdminId: adminId,
  });

  invalidateTenantStatusCache(schoolId);
  invalidatePlatformDashboardCache();

  const refreshed = await getSchoolById(schoolId);
  return {
    school: refreshed.school,
    provisioning,
  };
}

/**
 * Lists schools from `control.schools` with optional status, province, and text filters,
 * enriching active schools in parallel with live tenant student/staff/class counts.
 */
export async function listSchools(
  filters: SchoolListFilters = {}
): Promise<SchoolRegistryDetail[]> {
  const normalizedProvince = filters.province?.trim().replace(/\s+Province$/i, '') || null;
  const searchPattern = filters.search ? `%${filters.search.trim()}%` : null;

  const schools = await dbManager.withControlSchema(async (client) => {
    const res = await client.query<SchoolRow>(
      `SELECT id, code, name, legal_entity_name, logo_url, address, province, district,
              contact_email, contact_phone, timezone, status, server_id, schema_name,
              provisioned_at, created_at, updated_at
       FROM schools
       WHERE ($1::text IS NULL OR status::text = $1)
         AND ($2::text IS NULL OR LOWER(COALESCE(province, '')) LIKE LOWER($2 || '%'))
         AND (
           $3::text IS NULL
           OR name ILIKE $3
           OR code ILIKE $3
           OR id ILIKE $3
         )
       ORDER BY created_at DESC`,
      [filters.status ?? null, normalizedProvince, searchPattern]
    );

    return res.rows.map(mapSchoolRow);
  });

  const activeSchools = schools.filter((s) => s.status === 'ACTIVE');
  if (activeSchools.length === 0) {
    return schools;
  }

  const metricsMap = new Map<
    string,
    { totalStudents: number; totalTeachers: number; totalClassrooms: number; principalName?: string }
  >();

  await Promise.all(
    activeSchools.map(async (school) => {
      try {
        const metrics = await dbManager.withSchoolSchema(school.id, async (client) => {
          const res = await client.query<{
            student_count: number;
            teacher_count: number;
            class_count: number;
            principal_name: string | null;
          }>(
            `SELECT
               (SELECT COUNT(*)::int FROM students WHERE status = 'ACTIVE') AS student_count,
               (SELECT COUNT(*)::int FROM staff WHERE status = 'ACTIVE') AS teacher_count,
               (SELECT COUNT(*)::int FROM class_streams) AS class_count,
               (SELECT principal_name FROM school_settings LIMIT 1) AS principal_name`
          );
          return res.rows[0];
        });

        if (metrics) {
          metricsMap.set(school.id, {
            totalStudents: metrics.student_count ?? 0,
            totalTeachers: metrics.teacher_count ?? 0,
            totalClassrooms: metrics.class_count ?? 0,
            ...(metrics.principal_name ? { principalName: metrics.principal_name } : {}),
          });
        }
      } catch {
        // Ignore unprovisioned or incomplete schemas
      }
    })
  );

  return schools.map((school) => {
    const m = metricsMap.get(school.id);
    return m ? { ...school, ...m } : school;
  });
}

export interface SchoolPrimaryAdminSummary {
  email: string;
  fullName: string;
  isActive: boolean;
}

/**
 * Fetches detailed registry metadata, primary portal admin info, and recent provisioning jobs.
 */
export async function getSchoolById(schoolId: string): Promise<{
  school: SchoolRegistryDetail;
  primaryAdmin: SchoolPrimaryAdminSummary | null;
  jobs: ProvisioningJobSummary[];
}> {
  const school = await dbManager.withControlSchema(async (client) => {
    const res = await client.query<SchoolRow>(
      `SELECT id, code, name, legal_entity_name, logo_url, address, province, district,
              contact_email, contact_phone, timezone, status, server_id, schema_name,
              provisioned_at, created_at, updated_at
       FROM schools
       WHERE id = $1
       LIMIT 1`,
      [schoolId]
    );

    const row = res.rows[0] ?? null;
    if (!row) {
      throw createHttpError(404, 'SCHOOL_NOT_FOUND', `School '${schoolId}' not found.`);
    }

    return mapSchoolRow(row);
  });

  const [primaryAdmin, jobs] = await Promise.all([
    dbManager
      .withSchoolSchema(schoolId, async (client) => {
        const existsRes = await client.query<{ exists: boolean }>(
          `SELECT to_regclass('users') IS NOT NULL AS exists`
        );
        if (!existsRes.rows[0]?.exists) return null;
        const userRes = await client.query<{
          email: string;
          full_name: string;
          is_active: boolean;
        }>(
          `SELECT email, full_name, is_active
           FROM users
           ORDER BY is_primary_admin DESC, created_at ASC
           LIMIT 1`
        );
        const u = userRes.rows[0];
        return u ? { email: u.email, fullName: u.full_name, isActive: u.is_active } : null;
      })
      .catch(() => null),
    listProvisioningJobs({ schoolId }),
  ]);

  return { school, primaryAdmin, jobs: jobs.slice(0, 10) };
}

/**
 * Sets or resets a school administrator's login password directly from Platform Admin.
 * Activates the account if inactive and records an audit event.
 */
export async function updateSchoolAdminPassword(
  schoolId: string,
  input: UpdateSchoolAdminPasswordInput,
  actorAdminId: string
): Promise<{ email: string; fullName: string; isActive: boolean }> {
  const school = await dbManager.withControlSchema(async (client) => {
    const res = await client.query<{
      id: string;
      name: string;
      contact_email: string;
      status: SchoolStatus;
    }>(
      `SELECT id, name, contact_email, status
       FROM schools
       WHERE id = $1
       LIMIT 1`,
      [schoolId]
    );
    const row = res.rows[0] ?? null;
    if (!row) {
      throw createHttpError(404, 'SCHOOL_NOT_FOUND', `School '${schoolId}' not found.`);
    }
    if (row.status === 'ARCHIVED') {
      throw createHttpError(400, 'SCHOOL_ARCHIVED', 'Cannot update credentials for an archived school.');
    }
    return row;
  });

  const passwordHash = await hashPassword(input.newPassword);

  const updatedAdmin = await dbManager.withSchoolSchema(schoolId, async (client) => {
    const usersExists = await client.query<{ exists: boolean }>(
      `SELECT to_regclass('users') IS NOT NULL AS exists`
    );
    if (!usersExists.rows[0]?.exists) {
      throw createHttpError(
        409,
        'SCHOOL_NOT_PROVISIONED',
        'School schema does not contain user accounts yet. Provision the school first.'
      );
    }

    const targetRes = input.adminEmail
      ? await client.query<{ id: string; email: string; full_name: string }>(
          `SELECT id, email, full_name
           FROM users
           WHERE LOWER(email) = LOWER($1)
           LIMIT 1`,
          [input.adminEmail]
        )
      : await client.query<{ id: string; email: string; full_name: string }>(
          `SELECT id, email, full_name
           FROM users
           ORDER BY is_primary_admin DESC, created_at ASC
           LIMIT 1`
        );

    const existingUser = targetRes.rows[0] ?? null;

    if (existingUser) {
      const upd = await client.query<{ email: string; full_name: string; is_active: boolean }>(
        `UPDATE users
         SET password_hash = $1,
             is_active = TRUE,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $2
         RETURNING email, full_name, is_active`,
        [passwordHash, existingUser.id]
      );
      return upd.rows[0];
    }

    const fallbackEmail = (input.adminEmail || school.contact_email).trim().toLowerCase();
    const inserted = await client.query<{ id: string; email: string; full_name: string; is_active: boolean }>(
      `INSERT INTO users (
         staff_id, email, password_hash, full_name, is_primary_admin, is_active
       ) VALUES ('EMP-ADMIN-001', $1, $2, $3, TRUE, TRUE)
       RETURNING id, email, full_name, is_active`,
      [fallbackEmail, passwordHash, `${school.name} Administrator`]
    );

    const rolesExists = await client.query<{ exists: boolean }>(
      `SELECT to_regclass('user_roles') IS NOT NULL AND to_regclass('roles') IS NOT NULL AS exists`
    );
    if (rolesExists.rows[0]?.exists) {
      await client.query(
        `INSERT INTO user_roles (user_id, role_id)
         SELECT $1, id FROM roles WHERE name = 'Main Administrator'
         ON CONFLICT DO NOTHING`,
        [inserted.rows[0].id]
      );
    }

    return inserted.rows[0];
  });

  await dbManager.withControlSchema(async (client) => {
    await client.query(
      `INSERT INTO control_audit_logs (admin_id, action, target_school_id, details)
       VALUES ($1, 'SCHOOL_ADMIN_PASSWORD_UPDATED', $2, $3::jsonb)`,
      [actorAdminId, schoolId, JSON.stringify({ targetEmail: updatedAdmin.email })]
    );
  });

  return {
    email: updatedAdmin.email,
    fullName: updatedAdmin.full_name,
    isActive: updatedAdmin.is_active,
  };
}

/**
 * Transitions a school's operational lifecycle status (`ACTIVE`, `SUSPENDED`, `MAINTENANCE`, `ARCHIVED`)
 * and records a control audit log entry.
 */
export async function updateSchoolStatus(
  schoolId: string,
  input: UpdateSchoolStatusInput,
  adminId: string
): Promise<SchoolRegistryDetail> {
  return dbManager.withControlSchema(async (client) => {
    const existingRes = await client.query<{ status: SchoolStatus }>(
      `SELECT status FROM schools WHERE id = $1 LIMIT 1`,
      [schoolId]
    );

    const existing = existingRes.rows[0] ?? null;
    if (!existing) {
      throw createHttpError(404, 'SCHOOL_NOT_FOUND', `School '${schoolId}' not found.`);
    }

    if (
      existing.status !== 'PENDING_PROVISION' &&
      input.status === 'PENDING_PROVISION'
    ) {
      throw createHttpError(
        400,
        'INVALID_STATUS_TRANSITION',
        `Cannot revert school from '${existing.status}' back to 'PENDING_PROVISION'.`
      );
    }

    const updatedRes = await client.query<SchoolRow>(
      `UPDATE schools
       SET status = $2::school_status_enum,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING id, code, name, legal_entity_name, logo_url, address, province, district,
                 contact_email, contact_phone, timezone, status, server_id, schema_name,
                 provisioned_at, created_at, updated_at`,
      [schoolId, input.status]
    );

    await client.query(
      `INSERT INTO control_audit_logs (admin_id, action, target_school_id, details)
       VALUES ($1, 'SCHOOL_STATUS_UPDATED', $2, $3::jsonb)`,
      [
        adminId,
        schoolId,
        JSON.stringify({
          previousStatus: existing.status,
          newStatus: input.status,
          reason: input.reason ?? null,
        }),
      ]
    );

    const result = mapSchoolRow(updatedRes.rows[0]);
    invalidateTenantStatusCache(schoolId);
    invalidatePlatformDashboardCache();
    return result;
  });
}
