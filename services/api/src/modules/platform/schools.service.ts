import { z } from 'zod';
import type {
  ProvisioningJobSummary,
  SchoolRegistryEntry,
  SchoolStatus,
} from '@student-care/shared-types';
import { dbManager } from '../../database/connection-manager';
import { createHttpError } from '../../utils/http';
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
  autoProvision: z.boolean().default(true),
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
export type SchoolListFilters = z.infer<typeof schoolListQuerySchema>;

export interface SchoolRegistryDetail extends SchoolRegistryEntry {
  province?: string;
  district?: string;
  address?: string;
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
    createdByAdminId: adminId,
  });

  const refreshed = await getSchoolById(schoolId);
  return {
    school: refreshed.school,
    provisioning,
  };
}

/**
 * Lists schools from `control.schools` with optional status, province, and text filters.
 */
export async function listSchools(
  filters: SchoolListFilters = {}
): Promise<SchoolRegistryDetail[]> {
  const normalizedProvince = filters.province?.trim().replace(/\s+Province$/i, '') || null;
  const searchPattern = filters.search ? `%${filters.search.trim()}%` : null;

  return dbManager.withControlSchema(async (client) => {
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
}

/**
 * Fetches detailed registry metadata and recent provisioning jobs for a single school.
 */
export async function getSchoolById(schoolId: string): Promise<{
  school: SchoolRegistryDetail;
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

  const jobs = (await listProvisioningJobs({ schoolId })).slice(0, 10);
  return { school, jobs };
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

    return mapSchoolRow(updatedRes.rows[0]);
  });
}
