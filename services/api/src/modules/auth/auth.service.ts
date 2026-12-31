import { PoolClient } from 'pg';
import { env } from '../../config/env';
import { dbManager } from '../../database/connection-manager';
import type { AuthContext, AuthRealm } from '../../middleware/authenticate';
import type { SchoolStatus } from '@student-care/shared-types';
import type {
  ParentLoginInput,
  ParentRegisterInput,
  PlatformLoginInput,
  RefreshTokenInput,
  SchoolLoginInput,
} from './auth.schema';
import {
  computeDurationExpiryDate,
  hashPassword,
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyPassword,
  verifyRefreshToken,
} from './token.util';

export interface AuthenticatedUserSummary {
  id: string;
  email: string;
  fullName: string;
  role: string;
  realm: AuthRealm;
  schoolId?: string;
  schoolName?: string;
  permissions: string[];
}

export interface AuthSessionResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
  user: AuthenticatedUserSummary;
}

interface PlatformAdminRow {
  id: string;
  email: string;
  full_name: string;
  role: string;
  permissions: unknown;
  password_hash: string;
  is_active: boolean;
}

interface ControlSchoolLookupRow {
  id: string;
  code: string;
  name: string;
  status: SchoolStatus;
}

export interface TenantUserRow {
  id: string;
  email: string;
  full_name: string;
  password_hash: string;
  is_primary_admin: boolean;
  is_active: boolean;
}

interface TenantRbacRow {
  role_name: string;
  permission_code: string | null;
}

interface ParentIdentityRow {
  id: string;
  full_name: string | null;
  email: string;
  phone_number: string | null;
  password_hash: string | null;
  is_email_verified: boolean;
  is_active: boolean;
}

interface RefreshTokenRow {
  id: string;
  subject_id: string;
  realm: AuthRealm;
  school_id: string | null;
  expires_at: string | Date;
  revoked_at: string | Date | null;
}

export function createAuthServiceError(
  statusCode: number,
  code: string,
  message: string
): Error & { statusCode: number; code: string } {
  const err = new Error(message) as Error & { statusCode: number; code: string };
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

function normalizePermissions(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return Array.from(
    new Set(raw.filter((item): item is string => typeof item === 'string' && item.length > 0))
  );
}

/**
 * Mints an access + refresh JWT pair and persists the SHA-256 hash of the refresh token
 * inside `control.refresh_tokens` for rotation and revocation support.
 */
export async function issueSessionTokens(
  context: AuthContext
): Promise<{ accessToken: string; refreshToken: string; expiresIn: string }> {
  const accessToken = signAccessToken(context);
  const { token: refreshToken } = signRefreshToken({
    sub: context.sub,
    realm: context.realm,
    schoolId: context.schoolId,
  });

  const refreshExpiresAt = computeDurationExpiryDate(env.REFRESH_TOKEN_EXPIRES_IN);
  const tokenHash = hashToken(refreshToken);

  await dbManager.withControlSchema(async (client) => {
    await client.query(
      `INSERT INTO refresh_tokens (token_hash, subject_id, realm, school_id, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [tokenHash, context.sub, context.realm, context.schoolId ?? null, refreshExpiresAt]
    );
  });

  return {
    accessToken,
    refreshToken,
    expiresIn: env.JWT_EXPIRES_IN,
  };
}

/**
 * Authenticates a central Platform Administrator (`control.platform_admins`)
 * and issues a `PLATFORM`-realm JWT session.
 */
export async function loginPlatformAdmin(
  input: PlatformLoginInput
): Promise<AuthSessionResponse> {
  const admin = await dbManager.withControlSchema(async (client) => {
    const res = await client.query<PlatformAdminRow>(
      `SELECT id, email, full_name, role, permissions, password_hash, is_active
       FROM platform_admins
       WHERE LOWER(email) = LOWER($1)
       LIMIT 1`,
      [input.email]
    );
    return res.rows[0] ?? null;
  });

  if (!admin) {
    throw createAuthServiceError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  const passwordValid = await verifyPassword(input.password, admin.password_hash);
  if (!passwordValid) {
    throw createAuthServiceError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  if (!admin.is_active) {
    throw createAuthServiceError(403, 'ACCOUNT_DISABLED', 'Platform administrator account is disabled.');
  }

  await dbManager.withControlSchema(async (client) => {
    await client.query(
      `UPDATE platform_admins
       SET last_login_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [admin.id]
    );
  });

  const permissions = normalizePermissions(admin.permissions);
  const context: AuthContext = {
    sub: admin.id,
    realm: 'PLATFORM',
    role: admin.role,
    permissions,
    email: admin.email,
  };

  const tokens = await issueSessionTokens(context);

  return {
    ...tokens,
    user: {
      id: admin.id,
      email: admin.email,
      fullName: admin.full_name,
      role: admin.role,
      realm: 'PLATFORM',
      permissions,
    },
  };
}

async function resolveActiveSchool(input: {
  schoolId?: string;
  schoolCode?: string;
}): Promise<ControlSchoolLookupRow> {
  const school = await dbManager.withControlSchema(async (client) => {
    if (input.schoolId) {
      const res = await client.query<ControlSchoolLookupRow>(
        `SELECT id, code, name, status
         FROM schools
         WHERE id = $1
         LIMIT 1`,
        [input.schoolId]
      );
      return res.rows[0] ?? null;
    }

    const res = await client.query<ControlSchoolLookupRow>(
      `SELECT id, code, name, status
       FROM schools
       WHERE UPPER(code) = UPPER($1)
       LIMIT 1`,
      [input.schoolCode]
    );
    return res.rows[0] ?? null;
  });

  if (!school) {
    throw createAuthServiceError(404, 'SCHOOL_NOT_FOUND', 'Target school could not be found.');
  }

  if (school.status !== 'ACTIVE') {
    throw createAuthServiceError(
      403,
      'SCHOOL_NOT_ACTIVE',
      `School '${school.name}' is currently ${school.status}.`
    );
  }

  return school;
}

export async function loadTenantRbac(
  client: PoolClient,
  user: TenantUserRow
): Promise<{ user: TenantUserRow; primaryRole: string; permissions: string[] }> {
  const rbacRes = await client.query<TenantRbacRow>(
    `SELECT r.name AS role_name, p.code AS permission_code
     FROM user_roles ur
     JOIN roles r ON r.id = ur.role_id
     LEFT JOIN role_permissions rp ON rp.role_id = r.id
     LEFT JOIN permissions p ON p.id = rp.permission_id
     WHERE ur.user_id = $1`,
    [user.id]
  );

  const roleNames = Array.from(new Set(rbacRes.rows.map((r) => r.role_name)));
  const permissions = Array.from(
    new Set(
      rbacRes.rows
        .map((r) => r.permission_code)
        .filter((code): code is string => typeof code === 'string' && code.length > 0)
    )
  );

  const primaryRole =
    roleNames[0] ?? (user.is_primary_admin ? 'Main Administrator' : 'SCHOOL_STAFF');
  if (user.is_primary_admin && !permissions.includes('*')) {
    permissions.unshift('*');
  }

  return { user, primaryRole, permissions };
}

/**
 * Authenticates School Staff (`sc_school_<id>.users`) against the school's isolated schema
 * and issues a `SCHOOL`-realm JWT session bound to `schoolId`.
 */
export async function loginSchoolStaff(
  input: SchoolLoginInput
): Promise<AuthSessionResponse> {
  const school = await resolveActiveSchool(input);

  const tenantAuth = await dbManager.withSchoolSchema(school.id, async (client) => {
    const userRes = await client.query<TenantUserRow>(
      `SELECT id, email, full_name, password_hash, is_primary_admin, is_active
       FROM users
       WHERE LOWER(email) = LOWER($1)
       LIMIT 1`,
      [input.email]
    );

    const user = userRes.rows[0] ?? null;
    if (!user) {
      return null;
    }

    const passwordValid = await verifyPassword(input.password, user.password_hash);
    if (!passwordValid) {
      return null;
    }

    if (!user.is_active) {
      throw createAuthServiceError(403, 'ACCOUNT_DISABLED', 'Staff account is disabled.');
    }

    const rbac = await loadTenantRbac(client, user);

    await client.query(
      `UPDATE users
       SET last_login_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [user.id]
    );

    return rbac;
  });

  if (!tenantAuth) {
    throw createAuthServiceError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  const context: AuthContext = {
    sub: tenantAuth.user.id,
    realm: 'SCHOOL',
    role: tenantAuth.primaryRole,
    schoolId: school.id,
    permissions: tenantAuth.permissions,
    email: tenantAuth.user.email,
  };

  const tokens = await issueSessionTokens(context);

  return {
    ...tokens,
    user: {
      id: tenantAuth.user.id,
      email: tenantAuth.user.email,
      fullName: tenantAuth.user.full_name,
      role: tenantAuth.primaryRole,
      realm: 'SCHOOL',
      schoolId: school.id,
      schoolName: school.name,
      permissions: tenantAuth.permissions,
    },
  };
}

/**
 * Registers a new central Parent identity (`control.central_parent_identities`)
 * and returns an authenticated `PARENT`-realm session.
 */
export async function registerParent(
  input: ParentRegisterInput
): Promise<AuthSessionResponse> {
  const passwordHash = await hashPassword(input.password);

  const parent = await dbManager.withControlSchema(async (client) => {
    const existing = await client.query<{ id: string }>(
      `SELECT id
       FROM central_parent_identities
       WHERE LOWER(email) = LOWER($1)
          OR ($2::varchar IS NOT NULL AND phone_number = $2)
       LIMIT 1`,
      [input.email, input.phoneNumber ?? null]
    );

    if (existing.rows.length > 0) {
      throw createAuthServiceError(
        409,
        'ACCOUNT_EXISTS',
        'A parent account with that email or phone number already exists.'
      );
    }

    const inserted = await client.query<ParentIdentityRow>(
      `INSERT INTO central_parent_identities (
         full_name, email, phone_number, auth_provider, password_hash,
         is_email_verified, is_active, last_login_at
       ) VALUES ($1, $2, $3, 'LOCAL', $4, FALSE, TRUE, CURRENT_TIMESTAMP)
       RETURNING id, full_name, email, phone_number, password_hash, is_email_verified, is_active`,
      [input.fullName, input.email.toLowerCase(), input.phoneNumber ?? null, passwordHash]
    );

    return inserted.rows[0];
  });

  const permissions = ['parent:self'];
  const context: AuthContext = {
    sub: parent.id,
    realm: 'PARENT',
    role: 'PARENT',
    permissions,
    email: parent.email,
  };

  const tokens = await issueSessionTokens(context);

  return {
    ...tokens,
    user: {
      id: parent.id,
      email: parent.email,
      fullName: parent.full_name ?? input.fullName,
      role: 'PARENT',
      realm: 'PARENT',
      permissions,
    },
  };
}

/**
 * Authenticates an existing Parent identity (`control.central_parent_identities`).
 */
export async function loginParent(input: ParentLoginInput): Promise<AuthSessionResponse> {
  const parent = await dbManager.withControlSchema(async (client) => {
    const res = await client.query<ParentIdentityRow>(
      `SELECT id, full_name, email, phone_number, password_hash, is_email_verified, is_active
       FROM central_parent_identities
       WHERE LOWER(email) = LOWER($1)
       LIMIT 1`,
      [input.email]
    );
    return res.rows[0] ?? null;
  });

  if (!parent || !parent.password_hash) {
    throw createAuthServiceError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  const passwordValid = await verifyPassword(input.password, parent.password_hash);
  if (!passwordValid) {
    throw createAuthServiceError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  if (!parent.is_active) {
    throw createAuthServiceError(403, 'ACCOUNT_DISABLED', 'Parent account is disabled.');
  }

  await dbManager.withControlSchema(async (client) => {
    await client.query(
      `UPDATE central_parent_identities
       SET last_login_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [parent.id]
    );
  });

  const permissions = ['parent:self'];
  const context: AuthContext = {
    sub: parent.id,
    realm: 'PARENT',
    role: 'PARENT',
    permissions,
    email: parent.email,
  };

  const tokens = await issueSessionTokens(context);

  return {
    ...tokens,
    user: {
      id: parent.id,
      email: parent.email,
      fullName: parent.full_name ?? parent.email,
      role: 'PARENT',
      realm: 'PARENT',
      permissions,
    },
  };
}

/**
 * Validates and rotates a refresh token across PLATFORM, SCHOOL, or PARENT realms,
 * reloading active account status and live permissions from PostgreSQL.
 */
export async function refreshAccessToken(
  input: RefreshTokenInput
): Promise<AuthSessionResponse> {
  const verifiedPayload = verifyRefreshToken(input.refreshToken);
  const incomingHash = hashToken(input.refreshToken);

  const storedToken = await dbManager.withControlSchema(async (client) => {
    const res = await client.query<RefreshTokenRow>(
      `SELECT id, subject_id, realm, school_id, expires_at, revoked_at
       FROM refresh_tokens
       WHERE token_hash = $1
       LIMIT 1`,
      [incomingHash]
    );

    const tokenRow = res.rows[0] ?? null;
    if (!tokenRow || tokenRow.revoked_at || new Date(tokenRow.expires_at) <= new Date()) {
      throw createAuthServiceError(
        401,
        'INVALID_REFRESH_TOKEN',
        'Refresh token is invalid, expired, or has been revoked.'
      );
    }

    await client.query(
      `UPDATE refresh_tokens
       SET revoked_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [tokenRow.id]
    );

    return tokenRow;
  });

  if (storedToken.realm === 'PLATFORM') {
    const admin = await dbManager.withControlSchema(async (client) => {
      const res = await client.query<PlatformAdminRow>(
        `SELECT id, email, full_name, role, permissions, password_hash, is_active
         FROM platform_admins
         WHERE id = $1
         LIMIT 1`,
        [storedToken.subject_id]
      );
      return res.rows[0] ?? null;
    });

    if (!admin || !admin.is_active) {
      throw createAuthServiceError(403, 'ACCOUNT_DISABLED', 'Platform administrator account is inactive.');
    }

    const permissions = normalizePermissions(admin.permissions);
    const tokens = await issueSessionTokens({
      sub: admin.id,
      realm: 'PLATFORM',
      role: admin.role,
      permissions,
      email: admin.email,
    });

    return {
      ...tokens,
      user: {
        id: admin.id,
        email: admin.email,
        fullName: admin.full_name,
        role: admin.role,
        realm: 'PLATFORM',
        permissions,
      },
    };
  }

  if (storedToken.realm === 'SCHOOL') {
    const schoolId = storedToken.school_id ?? verifiedPayload.schoolId;
    if (!schoolId) {
      throw createAuthServiceError(401, 'INVALID_REFRESH_TOKEN', 'Missing school context on refresh token.');
    }

    const school = await resolveActiveSchool({ schoolId });
    const tenantUser = await dbManager.withSchoolSchema(school.id, async (client) => {
      const userRes = await client.query<TenantUserRow>(
        `SELECT id, email, full_name, password_hash, is_primary_admin, is_active
         FROM users
         WHERE id = $1
         LIMIT 1`,
        [storedToken.subject_id]
      );
      const user = userRes.rows[0] ?? null;
      if (!user || !user.is_active) {
        return null;
      }

      return loadTenantRbac(client, user);
    });

    if (!tenantUser) {
      throw createAuthServiceError(403, 'ACCOUNT_DISABLED', 'School staff account is inactive.');
    }

    const tokens = await issueSessionTokens({
      sub: tenantUser.user.id,
      realm: 'SCHOOL',
      role: tenantUser.primaryRole,
      schoolId: school.id,
      permissions: tenantUser.permissions,
      email: tenantUser.user.email,
    });

    return {
      ...tokens,
      user: {
        id: tenantUser.user.id,
        email: tenantUser.user.email,
        fullName: tenantUser.user.full_name,
        role: tenantUser.primaryRole,
        realm: 'SCHOOL',
        schoolId: school.id,
        schoolName: school.name,
        permissions: tenantUser.permissions,
      },
    };
  }

  const parent = await dbManager.withControlSchema(async (client) => {
    const res = await client.query<ParentIdentityRow>(
      `SELECT id, full_name, email, phone_number, password_hash, is_email_verified, is_active
       FROM central_parent_identities
       WHERE id = $1
       LIMIT 1`,
      [storedToken.subject_id]
    );
    return res.rows[0] ?? null;
  });

  if (!parent || !parent.is_active) {
    throw createAuthServiceError(403, 'ACCOUNT_DISABLED', 'Parent account is inactive.');
  }

  const permissions = ['parent:self'];
  const tokens = await issueSessionTokens({
    sub: parent.id,
    realm: 'PARENT',
    role: 'PARENT',
    permissions,
    email: parent.email,
  });

  return {
    ...tokens,
    user: {
      id: parent.id,
      email: parent.email,
      fullName: parent.full_name ?? parent.email,
      role: 'PARENT',
      realm: 'PARENT',
      permissions,
    },
  };
}

/**
 * Revokes an active refresh token on logout.
 */
export async function logoutSession(rawRefreshToken?: string): Promise<void> {
  if (!rawRefreshToken) {
    return;
  }
  const tokenHash = hashToken(rawRefreshToken);
  await dbManager.withControlSchema(async (client) => {
    await client.query(
      `UPDATE refresh_tokens
       SET revoked_at = CURRENT_TIMESTAMP
       WHERE token_hash = $1 AND revoked_at IS NULL`,
      [tokenHash]
    );
  });
}

