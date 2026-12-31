import { z } from 'zod';
import { dbManager } from '../../database/connection-manager';
import { createHttpError } from '../../utils/http';
import { hashPassword } from '../auth/token.util';

export const createPlatformAdminSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email address is required.'),
  fullName: z.string().trim().min(2, 'Full name is required.').max(255),
  role: z.string().trim().min(2).max(50).default('PLATFORM_OPERATOR'),
  permissions: z.array(z.string().trim().min(1)).min(1),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters long.')
    .max(128),
});

export const updatePlatformAdminAccessSchema = z
  .object({
    role: z.string().trim().min(2).max(50).optional(),
    permissions: z.array(z.string().trim().min(1)).min(1).optional(),
    isActive: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.role !== undefined ||
      data.permissions !== undefined ||
      data.isActive !== undefined,
    { message: 'At least one field (role, permissions, or isActive) must be updated.' }
  );

export const parentListQuerySchema = z.object({
  search: z.string().trim().optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

export const updateParentStatusSchema = z.object({
  isActive: z.boolean(),
  reason: z.string().trim().max(500).optional(),
});

export const parentAuditQuerySchema = z.object({
  schoolId: z.string().trim().optional(),
  parentIdentityId: z.string().trim().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export type CreatePlatformAdminInput = z.infer<typeof createPlatformAdminSchema>;
export type UpdatePlatformAdminAccessInput = z.infer<typeof updatePlatformAdminAccessSchema>;
export type ParentListQuery = z.infer<typeof parentListQuerySchema>;
export type UpdateParentStatusInput = z.infer<typeof updateParentStatusSchema>;
export type ParentAuditQuery = z.infer<typeof parentAuditQuerySchema>;

export interface PlatformAdminSummary {
  id: string;
  email: string;
  fullName: string;
  role: string;
  permissions: string[];
  isActive: boolean;
  lastLoginAt?: string;
  createdAt: string;
}

export interface CentralParentSummary {
  id: string;
  fullName: string | null;
  email: string;
  phoneNumber: string | null;
  authProvider: string;
  isEmailVerified: boolean;
  isActive: boolean;
  linkedChildrenCount: number;
  lastLoginAt?: string;
  createdAt: string;
}

export interface ParentLinkAuditEntry {
  id: string;
  parentIdentityId: string;
  parentEmail: string | null;
  parentFullName: string | null;
  schoolId: string;
  schoolName: string | null;
  schoolStudentId: string;
  schoolGuardianId: string;
  action: string;
  performedByType: string;
  performedById: string;
  reason: string | null;
  createdAt: string;
}

interface PlatformAdminRow {
  id: string;
  email: string;
  full_name: string;
  role: string;
  permissions: unknown;
  is_active: boolean;
  last_login_at: Date | string | null;
  created_at: Date | string;
}

function formatDate(val: Date | string | null | undefined): string | undefined {
  if (!val) {
    return undefined;
  }
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function parsePermissionList(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((p): p is string => typeof p === 'string' && p.length > 0);
}

function mapAdminRow(row: PlatformAdminRow): PlatformAdminSummary {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    permissions: parsePermissionList(row.permissions),
    isActive: row.is_active,
    ...(row.last_login_at ? { lastLoginAt: formatDate(row.last_login_at) } : {}),
    createdAt: formatDate(row.created_at) ?? new Date().toISOString(),
  };
}

/**
 * Lists all platform administrator accounts without exposing credential hashes or MFA secrets.
 */
export async function listPlatformAdmins(): Promise<PlatformAdminSummary[]> {
  return dbManager.withControlSchema(async (client) => {
    const res = await client.query<PlatformAdminRow>(
      `SELECT id, email, full_name, role, permissions, is_active, last_login_at, created_at
       FROM platform_admins
       ORDER BY created_at ASC`
    );
    return res.rows.map(mapAdminRow);
  });
}

/**
 * Creates a new Platform Administrator or Operator account with explicit RBAC permissions.
 */
export async function createPlatformAdmin(
  input: CreatePlatformAdminInput,
  actorAdminId: string
): Promise<PlatformAdminSummary> {
  const passwordHash = await hashPassword(input.password);

  return dbManager.withControlSchema(async (client) => {
    const existing = await client.query<{ id: string }>(
      `SELECT id FROM platform_admins WHERE LOWER(email) = LOWER($1) LIMIT 1`,
      [input.email]
    );
    if (existing.rows.length > 0) {
      throw createHttpError(
        409,
        'ADMIN_EXISTS',
        `A platform administrator with email '${input.email}' already exists.`
      );
    }

    const res = await client.query<PlatformAdminRow>(
      `INSERT INTO platform_admins (email, full_name, role, permissions, password_hash, is_active)
       VALUES ($1, $2, $3, $4::jsonb, $5, TRUE)
       RETURNING id, email, full_name, role, permissions, is_active, last_login_at, created_at`,
      [
        input.email,
        input.fullName,
        input.role,
        JSON.stringify(input.permissions),
        passwordHash,
      ]
    );

    const created = res.rows[0];

    await client.query(
      `INSERT INTO control_audit_logs (admin_id, action, details)
       VALUES ($1, 'PLATFORM_ADMIN_CREATED', $2::jsonb)`,
      [
        actorAdminId,
        JSON.stringify({ targetAdminId: created.id, email: created.email, role: created.role }),
      ]
    );

    return mapAdminRow(created);
  });
}

/**
 * Updates another platform administrator's role, permissions, or active status.
 * Self-modification is strictly blocked to prevent privilege escalation or lockout.
 */
export async function updatePlatformAdminAccess(
  targetAdminId: string,
  input: UpdatePlatformAdminAccessInput,
  actorAdminId: string
): Promise<PlatformAdminSummary> {
  if (targetAdminId === actorAdminId) {
    throw createHttpError(
      403,
      'SELF_MODIFICATION_FORBIDDEN',
      'Administrators cannot modify their own role, permissions, or active status.'
    );
  }

  return dbManager.withControlSchema(async (client) => {
    const currentRes = await client.query<PlatformAdminRow>(
      `SELECT id, email, full_name, role, permissions, is_active, last_login_at, created_at
       FROM platform_admins
       WHERE id = $1
       LIMIT 1`,
      [targetAdminId]
    );

    const current = currentRes.rows[0] ?? null;
    if (!current) {
      throw createHttpError(404, 'ADMIN_NOT_FOUND', 'Target platform administrator was not found.');
    }

    const nextRole = input.role ?? current.role;
    const nextPermissions = input.permissions ?? parsePermissionList(current.permissions);
    const nextIsActive = input.isActive ?? current.is_active;

    const updatedRes = await client.query<PlatformAdminRow>(
      `UPDATE platform_admins
       SET role = $2,
           permissions = $3::jsonb,
           is_active = $4,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING id, email, full_name, role, permissions, is_active, last_login_at, created_at`,
      [targetAdminId, nextRole, JSON.stringify(nextPermissions), nextIsActive]
    );

    await client.query(
      `INSERT INTO control_audit_logs (admin_id, action, details)
       VALUES ($1, 'PLATFORM_ADMIN_ACCESS_UPDATED', $2::jsonb)`,
      [
        actorAdminId,
        JSON.stringify({
          targetAdminId,
          previousRole: current.role,
          nextRole,
          nextIsActive,
        }),
      ]
    );

    return mapAdminRow(updatedRes.rows[0]);
  });
}

/**
 * Lists central parent accounts along with their linked active children counts.
 */
export async function listCentralParents(
  filters: ParentListQuery = {}
): Promise<CentralParentSummary[]> {
  const searchPattern = filters.search ? `%${filters.search}%` : null;

  return dbManager.withControlSchema(async (client) => {
    const res = await client.query<{
      id: string;
      full_name: string | null;
      email: string;
      phone_number: string | null;
      auth_provider: string;
      is_email_verified: boolean;
      is_active: boolean;
      linked_children_count: string;
      last_login_at: Date | string | null;
      created_at: Date | string;
    }>(
      `SELECT p.id,
              p.full_name,
              p.email,
              p.phone_number,
              p.auth_provider::text AS auth_provider,
              p.is_email_verified,
              p.is_active,
              COUNT(psa.id) FILTER (WHERE psa.is_active = TRUE)::text AS linked_children_count,
              p.last_login_at,
              p.created_at
       FROM central_parent_identities p
       LEFT JOIN parent_student_associations psa ON psa.parent_identity_id = p.id
       WHERE ($1::boolean IS NULL OR p.is_active = $1)
         AND (
           $2::text IS NULL
           OR COALESCE(p.full_name, '') ILIKE $2
           OR p.email ILIKE $2
           OR COALESCE(p.phone_number, '') ILIKE $2
         )
       GROUP BY p.id
       ORDER BY p.created_at DESC
       LIMIT 200`,
      [filters.isActive ?? null, searchPattern]
    );

    return res.rows.map((row) => ({
      id: row.id,
      fullName: row.full_name,
      email: row.email,
      phoneNumber: row.phone_number,
      authProvider: row.auth_provider,
      isEmailVerified: row.is_email_verified,
      isActive: row.is_active,
      linkedChildrenCount: Number(row.linked_children_count),
      ...(row.last_login_at ? { lastLoginAt: formatDate(row.last_login_at) } : {}),
      createdAt: formatDate(row.created_at) ?? new Date().toISOString(),
    }));
  });
}

/**
 * Suspends or reactivates a central parent identity and records an audit event.
 */
export async function updateCentralParentStatus(
  parentId: string,
  input: UpdateParentStatusInput,
  actorAdminId: string
): Promise<{ id: string; email: string; isActive: boolean }> {
  return dbManager.withControlSchema(async (client) => {
    const updatedRes = await client.query<{ id: string; email: string; is_active: boolean }>(
      `UPDATE central_parent_identities
       SET is_active = $2,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING id, email, is_active`,
      [parentId, input.isActive]
    );

    const updated = updatedRes.rows[0] ?? null;
    if (!updated) {
      throw createHttpError(404, 'PARENT_NOT_FOUND', 'Central parent account not found.');
    }

    await client.query(
      `INSERT INTO control_audit_logs (admin_id, action, details)
       VALUES ($1, 'PARENT_ACCOUNT_STATUS_UPDATED', $2::jsonb)`,
      [
        actorAdminId,
        JSON.stringify({
          parentIdentityId: parentId,
          isActive: input.isActive,
          reason: input.reason ?? null,
        }),
      ]
    );

    return {
      id: updated.id,
      email: updated.email,
      isActive: updated.is_active,
    };
  });
}

/**
 * Queries cross-school parent-child link/unlink security audit logs.
 */
export async function listParentLinkAudits(
  query: ParentAuditQuery
): Promise<ParentLinkAuditEntry[]> {
  return dbManager.withControlSchema(async (client) => {
    const res = await client.query<{
      id: string;
      parent_identity_id: string;
      parent_email: string | null;
      parent_full_name: string | null;
      school_id: string;
      school_name: string | null;
      school_student_id: string;
      school_guardian_id: string;
      action: string;
      performed_by_type: string;
      performed_by_id: string;
      reason: string | null;
      created_at: Date | string;
    }>(
      `SELECT l.id,
              l.parent_identity_id,
              p.email AS parent_email,
              p.full_name AS parent_full_name,
              l.school_id,
              s.name AS school_name,
              l.school_student_id,
              l.school_guardian_id,
              l.action,
              l.performed_by_type,
              l.performed_by_id,
              l.reason,
              l.created_at
       FROM parent_link_audit_logs l
       LEFT JOIN central_parent_identities p ON p.id = l.parent_identity_id
       LEFT JOIN schools s ON s.id = l.school_id
       WHERE ($1::varchar IS NULL OR l.school_id = $1)
         AND ($2::uuid IS NULL OR l.parent_identity_id = $2)
       ORDER BY l.created_at DESC
       LIMIT $3`,
      [query.schoolId ?? null, query.parentIdentityId ?? null, query.limit]
    );

    return res.rows.map((row) => ({
      id: row.id,
      parentIdentityId: row.parent_identity_id,
      parentEmail: row.parent_email,
      parentFullName: row.parent_full_name,
      schoolId: row.school_id,
      schoolName: row.school_name,
      schoolStudentId: row.school_student_id,
      schoolGuardianId: row.school_guardian_id,
      action: row.action,
      performedByType: row.performed_by_type,
      performedById: row.performed_by_id,
      reason: row.reason,
      createdAt: formatDate(row.created_at) ?? new Date().toISOString(),
    }));
  });
}

