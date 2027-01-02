import type { SchoolStatus } from '@student-care/shared-types';
import { dbManager } from '../../database/connection-manager';
import type { AuthContext } from '../../middleware/authenticate';
import type { ActivateAccountInput } from './auth.schema';
import {
  type AuthSessionResponse,
  type TenantUserRow,
  createAuthServiceError,
  issueSessionTokens,
  loadTenantRbac,
} from './auth.service';
import { generateOpaqueToken, hashPassword, hashToken } from './token.util';

export interface AdminInvitationPayload {
  email: string;
  fullName: string;
  staffId: string;
  tokenHash: string;
  expiresAt: string;
  activatedAt: string | null;
}

interface InvitationJobRow {
  job_id: string;
  school_id: string;
  school_code: string;
  school_name: string;
  school_status: SchoolStatus;
  step_payload: {
    adminInvitation?: AdminInvitationPayload;
  } | null;
}

const DEFAULT_INVITE_TTL_HOURS = 72;

/**
 * Generates an opaque one-time invitation token alongside its SHA-256 metadata payload
 * stored on `control.provisioning_jobs.step_payload`.
 */
export function buildAdminInvitation(params: {
  email: string;
  fullName: string;
  staffId?: string;
  ttlHours?: number;
}): { rawToken: string; invitation: AdminInvitationPayload } {
  const rawToken = generateOpaqueToken(32);
  const ttlMs = (params.ttlHours ?? DEFAULT_INVITE_TTL_HOURS) * 60 * 60 * 1000;

  return {
    rawToken,
    invitation: {
      email: params.email.trim().toLowerCase(),
      fullName: params.fullName.trim(),
      staffId: params.staffId?.trim() || 'EMP-ADMIN-001',
      tokenHash: hashToken(rawToken),
      expiresAt: new Date(Date.now() + ttlMs).toISOString(),
      activatedAt: null,
    },
  };
}

/**
 * Activates an invited School Primary Administrator using a single-use token,
 * sets their chosen password inside `sc_school_<schoolId>.users`, marks the invitation used,
 * logs an audit entry in `control.control_audit_logs`, and returns an authenticated session.
 */
export async function activateInvitedAdmin(
  input: ActivateAccountInput,
  metadata?: { ipAddress?: string; userAgent?: string }
): Promise<AuthSessionResponse> {
  const incomingTokenHash = hashToken(input.token);

  const lockedJob = await dbManager.withControlSchema(async (client) => {
    const res = await client.query<InvitationJobRow>(
      `SELECT pj.id AS job_id,
              pj.school_id,
              s.code AS school_code,
              s.name AS school_name,
              s.status AS school_status,
              pj.step_payload
       FROM provisioning_jobs pj
       JOIN schools s ON s.id = pj.school_id
       WHERE pj.school_id = $1
         AND pj.step_payload->'adminInvitation'->>'tokenHash' = $2
       ORDER BY pj.created_at DESC
       LIMIT 1
       FOR UPDATE OF pj`,
      [input.schoolId, incomingTokenHash]
    );

    const row = res.rows[0] ?? null;
    const invitation = row?.step_payload?.adminInvitation;

    if (!row || !invitation) {
      throw createAuthServiceError(
        400,
        'INVALID_ACTIVATION_TOKEN',
        'Activation token is invalid for this school.'
      );
    }

    if (row.school_status !== 'ACTIVE') {
      throw createAuthServiceError(
        403,
        'SCHOOL_NOT_ACTIVE',
        `School '${row.school_name}' is currently ${row.school_status}.`
      );
    }

    if (invitation.activatedAt) {
      throw createAuthServiceError(
        409,
        'INVITATION_ALREADY_USED',
        'This administrator invitation has already been activated.'
      );
    }

    if (new Date(invitation.expiresAt).getTime() <= Date.now()) {
      throw createAuthServiceError(
        410,
        'ACTIVATION_TOKEN_EXPIRED',
        'This activation link has expired. Request a new invitation from your Platform Administrator.'
      );
    }

    return { row, invitation };
  });

  const { row, invitation } = lockedJob;
  const targetFullName = input.fullName?.trim() || invitation.fullName;
  const passwordHash = await hashPassword(input.password);

  const tenantRbac = await dbManager.withSchoolSchema(row.school_id, async (client) => {
    const existingRes = await client.query<TenantUserRow>(
      `SELECT id, email, full_name, password_hash, is_primary_admin, is_active
       FROM users
       WHERE LOWER(email) = LOWER($1)
       LIMIT 1`,
      [invitation.email]
    );

    let activatedUser: TenantUserRow;

    if (existingRes.rows[0]) {
      const updatedRes = await client.query<TenantUserRow>(
        `UPDATE users
         SET password_hash = $1,
             full_name = $2,
             is_active = TRUE,
             last_login_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $3
         RETURNING id, email, full_name, password_hash, is_primary_admin, is_active`,
        [passwordHash, targetFullName, existingRes.rows[0].id]
      );
      activatedUser = updatedRes.rows[0];
    } else {
      const insertedRes = await client.query<TenantUserRow>(
        `INSERT INTO users (
           staff_id, email, password_hash, full_name, is_primary_admin, is_active, last_login_at
         ) VALUES ($1, $2, $3, $4, TRUE, TRUE, CURRENT_TIMESTAMP)
         RETURNING id, email, full_name, password_hash, is_primary_admin, is_active`,
        [invitation.staffId, invitation.email, passwordHash, targetFullName]
      );
      activatedUser = insertedRes.rows[0];

      // Attach the system 'Main Administrator' role if tenant RBAC seed has already run.
      await client.query(
        `INSERT INTO user_roles (user_id, role_id)
         SELECT $1, id
         FROM roles
         WHERE name = 'Main Administrator'
         ON CONFLICT DO NOTHING`,
        [activatedUser.id]
      );
    }

    return loadTenantRbac(client, activatedUser);
  });

  await dbManager.withControlSchema(async (client) => {
    const claimRes = await client.query(
      `UPDATE provisioning_jobs
       SET step_payload = jsonb_set(
             step_payload,
             '{adminInvitation,activatedAt}',
             to_jsonb(CURRENT_TIMESTAMP::text),
             true
           ),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
         AND (step_payload->'adminInvitation'->>'activatedAt') IS NULL`,
      [row.job_id]
    );

    if ((claimRes.rowCount ?? 0) === 0) {
      throw createAuthServiceError(
        409,
        'INVITATION_ALREADY_USED',
        'This administrator invitation has already been activated.'
      );
    }

    await client.query(
      `INSERT INTO control_audit_logs (
         admin_id, action, target_school_id, ip_address, user_agent, details
       ) VALUES (NULL, 'ADMIN_ACCOUNT_ACTIVATED', $1, $2, $3, $4::jsonb)`,
      [
        row.school_id,
        metadata?.ipAddress ?? null,
        metadata?.userAgent ?? null,
        JSON.stringify({ email: invitation.email, userId: tenantRbac.user.id }),
      ]
    );
  });

  const context: AuthContext = {
    sub: tenantRbac.user.id,
    realm: 'SCHOOL',
    role: tenantRbac.primaryRole,
    schoolId: row.school_id,
    permissions: tenantRbac.permissions,
    email: tenantRbac.user.email,
  };

  const tokens = await issueSessionTokens(context);

  return {
    ...tokens,
    user: {
      id: tenantRbac.user.id,
      email: tenantRbac.user.email,
      fullName: tenantRbac.user.full_name,
      role: tenantRbac.primaryRole,
      realm: 'SCHOOL',
      schoolId: row.school_id,
      schoolCode: row.school_code,
      schoolName: row.school_name,
      permissions: tenantRbac.permissions,
    },
  };
}
