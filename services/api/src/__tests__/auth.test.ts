import express, { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PoolClient } from 'pg';
import { app } from '../app';
import { dbManager } from '../database/connection-manager';
import { authenticate } from '../middleware/authenticate';
import { requirePermission, requireRealm } from '../middleware/authorize';
import { errorHandler } from '../middleware/error-handler';
import { requireTenantContext } from '../middleware/tenant-context';
import { hashPassword, hashToken, signAccessToken, signRefreshToken } from '../modules/auth/token.util';

type MockQueryFn = (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; rowCount?: number }>;

function createMockClient(queryHandler: MockQueryFn): PoolClient {
  return {
    query: vi.fn(queryHandler),
  } as unknown as PoolClient;
}

describe('Auth Flows, JWT Middleware & Tenant Schema Isolation', () => {
  let validPasswordHash: string;

  beforeAll(async () => {
    validPasswordHash = await hashPassword('StrongPass@2026');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('JWT & RBAC Middleware', () => {
    it('rejects GET /api/v1/auth/me without a Bearer token', async () => {
      const res = await request(app).get('/api/v1/auth/me');

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('rejects GET /api/v1/auth/me with a malformed JWT', async () => {
      const res = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', 'Bearer invalid.jwt.token');

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_TOKEN');
    });

    it('returns decoded AuthContext on GET /api/v1/auth/me for a valid token', async () => {
      const token = signAccessToken({
        sub: 'admin-123',
        realm: 'PLATFORM',
        role: 'SUPER_ADMIN',
        permissions: ['*'],
        email: 'admin@studentcare.lk',
      });

      const res = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toMatchObject({
        sub: 'admin-123',
        realm: 'PLATFORM',
        role: 'SUPER_ADMIN',
        email: 'admin@studentcare.lk',
      });
    });

    it('blocks SCHOOL token from PLATFORM routes via requireRealm', async () => {
      const schoolToken = signAccessToken({
        sub: 'teacher-1',
        realm: 'SCHOOL',
        role: 'Teacher',
        schoolId: 'sch_royal_001',
        permissions: ['attendance.view'],
      });

      const res = await request(app)
        .get('/api/v1/platform/schools')
        .set('Authorization', `Bearer ${schoolToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN_REALM');
    });

    it('enforces granular permissions and wildcard permissions via requirePermission', async () => {
      const testApp = express();
      testApp.get(
        '/protected',
        authenticate,
        requireRealm('SCHOOL'),
        requirePermission('marks.publish'),
        (_req: Request, res: Response) => res.json({ ok: true })
      );
      testApp.use(errorHandler);

      const limitedToken = signAccessToken({
        sub: 'teacher-1',
        realm: 'SCHOOL',
        role: 'Teacher',
        schoolId: 'sch_royal_001',
        permissions: ['attendance.view'],
      });

      const deniedRes = await request(testApp)
        .get('/protected')
        .set('Authorization', `Bearer ${limitedToken}`);
      expect(deniedRes.status).toBe(403);
      expect(deniedRes.body.error.code).toBe('FORBIDDEN_PERMISSION');

      const wildcardToken = signAccessToken({
        sub: 'admin-1',
        realm: 'SCHOOL',
        role: 'Main Administrator',
        schoolId: 'sch_royal_001',
        permissions: ['*'],
      });

      const allowedRes = await request(testApp)
        .get('/protected')
        .set('Authorization', `Bearer ${wildcardToken}`);
      expect(allowedRes.status).toBe(200);
      expect(allowedRes.body).toEqual({ ok: true });
    });

    it('enforces tenant schema isolation and blocks SUSPENDED or cross-tenant access', async () => {
      const testApp = express();
      testApp.get(
        '/tenant/:schoolId/data',
        authenticate,
        requireTenantContext(),
        (req: Request, res: Response) => {
          res.json({
            schoolId: req.tenant?.schoolId,
            schemaName: req.tenant?.schemaName,
          });
        }
      );
      testApp.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
        if (err) {
          errorHandler(err as Error, _req, res, next);
          return;
        }
        next();
      });

      const schoolToken = signAccessToken({
        sub: 'staff-1',
        realm: 'SCHOOL',
        role: 'Teacher',
        schoolId: 'sch_royal_001',
        permissions: ['*'],
      });

      // Cross-tenant route parameter attempt must be blocked before hitting DB
      const crossTenantRes = await request(testApp)
        .get('/tenant/sch_ananda_002/data')
        .set('Authorization', `Bearer ${schoolToken}`);
      expect(crossTenantRes.status).toBe(403);
      expect(crossTenantRes.body.error.code).toBe('FORBIDDEN_TENANT_ACCESS');

      // Suspended school check
      vi.spyOn(dbManager, 'withControlSchema').mockImplementationOnce(async (fn) =>
        fn(
          createMockClient(async () => ({
            rows: [
              {
                id: 'sch_royal_001',
                status: 'SUSPENDED',
                schema_name: 'sc_school_sch_royal_001',
              },
            ],
          }))
        )
      );

      const suspendedRes = await request(testApp)
        .get('/tenant/sch_royal_001/data')
        .set('Authorization', `Bearer ${schoolToken}`);
      expect(suspendedRes.status).toBe(403);
      expect(suspendedRes.body.error.code).toBe('SCHOOL_NOT_ACTIVE');

      // Active school resolves deterministic schema name
      vi.spyOn(dbManager, 'withControlSchema').mockImplementationOnce(async (fn) =>
        fn(
          createMockClient(async () => ({
            rows: [
              {
                id: 'sch_royal_001',
                status: 'ACTIVE',
                schema_name: 'sc_school_sch_royal_001',
              },
            ],
          }))
        )
      );

      const okRes = await request(testApp)
        .get('/tenant/sch_royal_001/data')
        .set('Authorization', `Bearer ${schoolToken}`);
      expect(okRes.status).toBe(200);
      expect(okRes.body).toEqual({
        schoolId: 'sch_royal_001',
        schemaName: 'sc_school_sch_royal_001',
      });
    });
  });

  describe('Auth Endpoints (/api/v1/auth/*)', () => {
    it('logs in Platform Admin and rejects wrong password', async () => {
      vi.spyOn(dbManager, 'withControlSchema').mockImplementation(async (fn) =>
        fn(
          createMockClient(async (sql) => {
            if (sql.includes('FROM platform_admins')) {
              return {
                rows: [
                  {
                    id: '11111111-1111-1111-1111-111111111111',
                    email: 'admin@studentcare.lk',
                    full_name: 'Platform Super Admin',
                    role: 'SUPER_ADMIN',
                    permissions: ['*'],
                    password_hash: validPasswordHash,
                    is_active: true,
                  },
                ],
              };
            }
            return { rows: [], rowCount: 1 };
          })
        )
      );

      const badRes = await request(app)
        .post('/api/v1/auth/platform/login')
        .send({ email: 'admin@studentcare.lk', password: 'WrongPassword!' });
      expect(badRes.status).toBe(401);
      expect(badRes.body.error.code).toBe('INVALID_CREDENTIALS');

      const goodRes = await request(app)
        .post('/api/v1/auth/platform/login')
        .send({ email: 'admin@studentcare.lk', password: 'StrongPass@2026' });
      expect(goodRes.status).toBe(200);
      expect(goodRes.body.data.accessToken).toEqual(expect.any(String));
      expect(goodRes.body.data.refreshToken).toEqual(expect.any(String));
      expect(goodRes.body.data.user).toMatchObject({
        email: 'admin@studentcare.lk',
        realm: 'PLATFORM',
        role: 'SUPER_ADMIN',
      });
    });

    it('authenticates School Staff against isolated school schema', async () => {
      vi.spyOn(dbManager, 'withControlSchema').mockImplementation(async (fn) =>
        fn(
          createMockClient(async (sql) => {
            if (sql.includes('FROM schools')) {
              return {
                rows: [
                  {
                    id: 'sch_royal_001',
                    code: 'RC-COL',
                    name: 'Royal College',
                    status: 'ACTIVE',
                  },
                ],
              };
            }
            return { rows: [], rowCount: 1 };
          })
        )
      );

      const schoolSpy = vi
        .spyOn(dbManager, 'withSchoolSchema')
        .mockImplementation(async (_schoolId, fn) =>
          fn(
            createMockClient(async (sql) => {
              if (sql.includes('FROM users')) {
                return {
                  rows: [
                    {
                      id: '22222222-2222-2222-2222-222222222222',
                      email: 'principal@royal.lk',
                      full_name: 'Mr. Lal Dissanayake',
                      password_hash: validPasswordHash,
                      is_primary_admin: true,
                      is_active: true,
                    },
                  ],
                };
              }
              if (sql.includes('FROM user_roles')) {
                return {
                  rows: [{ role_name: 'Main Administrator', permission_code: null }],
                };
              }
              return { rows: [], rowCount: 1 };
            })
          )
        );

      const res = await request(app)
        .post('/api/v1/auth/school/login')
        .send({
          schoolCode: 'RC-COL',
          email: 'principal@royal.lk',
          password: 'StrongPass@2026',
        });

      expect(res.status).toBe(200);
      expect(schoolSpy).toHaveBeenCalledWith('sch_royal_001', expect.any(Function));
      expect(res.body.data.user).toMatchObject({
        realm: 'SCHOOL',
        schoolId: 'sch_royal_001',
        schoolName: 'Royal College',
        role: 'Main Administrator',
      });
    });

    it('registers a parent account and blocks duplicates with 409', async () => {
      let existingCheckCount = 0;

      vi.spyOn(dbManager, 'withControlSchema').mockImplementation(async (fn) =>
        fn(
          createMockClient(async (sql) => {
            if (sql.includes('SELECT id') && sql.includes('central_parent_identities')) {
              existingCheckCount += 1;
              return {
                rows: existingCheckCount === 1 ? [] : [{ id: '33333333-3333-3333-3333-333333333333' }],
              };
            }
            if (sql.includes('INSERT INTO central_parent_identities')) {
              return {
                rows: [
                  {
                    id: '33333333-3333-3333-3333-333333333333',
                    full_name: 'Sunil Silva',
                    email: 'sunil@gmail.com',
                    phone_number: '+94771234567',
                    password_hash: validPasswordHash,
                    is_email_verified: false,
                    is_active: true,
                  },
                ],
              };
            }
            return { rows: [], rowCount: 1 };
          })
        )
      );

      const createdRes = await request(app)
        .post('/api/v1/auth/parent/register')
        .send({
          fullName: 'Sunil Silva',
          email: 'sunil@gmail.com',
          phoneNumber: '+94771234567',
          password: 'Password123!',
        });
      expect(createdRes.status).toBe(201);
      expect(createdRes.body.data.user.realm).toBe('PARENT');

      const dupRes = await request(app)
        .post('/api/v1/auth/parent/register')
        .send({
          fullName: 'Sunil Silva',
          email: 'sunil@gmail.com',
          password: 'Password123!',
        });
      expect(dupRes.status).toBe(409);
      expect(dupRes.body.error.code).toBe('ACCOUNT_EXISTS');
    });

    it('blocks unverified parent login, verifies email code, and resets forgotten password', async () => {
      // Unverified login returns 403 EMAIL_NOT_VERIFIED
      vi.spyOn(dbManager, 'withControlSchema').mockImplementationOnce(async (fn) =>
        fn(
          createMockClient(async () => ({
            rows: [
              {
                id: 'parent-verify-1',
                full_name: 'Nimal Perera',
                email: 'nimal@gmail.com',
                phone_number: '+94771112233',
                password_hash: validPasswordHash,
                is_email_verified: false,
                is_active: true,
              },
            ],
          }))
        )
      );

      const unverifiedLogin = await request(app)
        .post('/api/v1/auth/parent/login')
        .send({ email: 'nimal@gmail.com', password: 'StrongPass@2026' });
      expect(unverifiedLogin.status).toBe(403);
      expect(unverifiedLogin.body.error.code).toBe('EMAIL_NOT_VERIFIED');

      // Email verification succeeds for valid 6-digit code
      const validOtp = '654321';
      vi.spyOn(dbManager, 'withControlSchema').mockImplementationOnce(async (fn) =>
        fn(
          createMockClient(async (sql) => {
            if (sql.includes('FROM central_parent_identities')) {
              return {
                rows: [{ id: 'parent-verify-1', email: 'nimal@gmail.com', is_email_verified: false }],
              };
            }
            if (sql.includes('FROM parent_verification_codes')) {
              return {
                rows: [
                  {
                    id: 'otp-1',
                    code_hash: hashToken(validOtp),
                    expires_at: new Date(Date.now() + 60_000).toISOString(),
                  },
                ],
              };
            }
            return { rows: [], rowCount: 1 };
          })
        )
      );

      const verifyRes = await request(app)
        .post('/api/v1/auth/parent/verify-email')
        .send({ email: 'nimal@gmail.com', code: validOtp });
      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.data.verified).toBe(true);

      // Forgot-password + reset-password succeeds
      const resetOtp = '123987';
      vi.spyOn(dbManager, 'withControlSchema').mockImplementationOnce(async (fn) =>
        fn(
          createMockClient(async (sql) => {
            if (sql.includes('FROM central_parent_identities')) {
              return { rows: [{ id: 'parent-verify-1' }] };
            }
            if (sql.includes('FROM parent_verification_codes')) {
              return {
                rows: [
                  {
                    id: 'otp-reset-1',
                    code_hash: hashToken(resetOtp),
                    expires_at: new Date(Date.now() + 60_000).toISOString(),
                  },
                ],
              };
            }
            return { rows: [], rowCount: 1 };
          })
        )
      );

      const resetRes = await request(app)
        .post('/api/v1/auth/parent/reset-password')
        .send({
          email: 'nimal@gmail.com',
          code: resetOtp,
          newPassword: 'NewStrongPass@2026',
        });
      expect(resetRes.status).toBe(200);
      expect(resetRes.body.data.reset).toBe(true);
    });

    it('rotates refresh tokens and rejects already-revoked tokens', async () => {
      const { token: validRefresh } = signRefreshToken({
        sub: 'parent-1',
        realm: 'PARENT',
      });
      const expectedHash = hashToken(validRefresh);

      vi.spyOn(dbManager, 'withControlSchema').mockImplementation(async (fn) =>
        fn(
          createMockClient(async (sql) => {
            if (sql.includes('FROM refresh_tokens')) {
              return {
                rows: [
                  {
                    id: 'rt-1',
                    subject_id: 'parent-1',
                    realm: 'PARENT',
                    school_id: null,
                    expires_at: new Date(Date.now() + 60_000).toISOString(),
                    revoked_at: null,
                  },
                ],
              };
            }
            if (sql.includes('FROM central_parent_identities')) {
              return {
                rows: [
                  {
                    id: 'parent-1',
                    full_name: 'Sunil Silva',
                    email: 'sunil@gmail.com',
                    phone_number: null,
                    password_hash: validPasswordHash,
                    is_email_verified: true,
                    is_active: true,
                  },
                ],
              };
            }
            return { rows: [], rowCount: 1 };
          })
        )
      );

      const refreshRes = await request(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: validRefresh });
      expect(refreshRes.status).toBe(200);
      expect(refreshRes.body.data.refreshToken).not.toBe(validRefresh);

      // Simulate revoked refresh token
      vi.spyOn(dbManager, 'withControlSchema').mockImplementationOnce(async (fn) =>
        fn(
          createMockClient(async (sql, params) => {
            expect(sql).toContain('FROM refresh_tokens');
            expect(params?.[0]).toBe(expectedHash);
            return {
              rows: [
                {
                  id: 'rt-1',
                  subject_id: 'parent-1',
                  realm: 'PARENT',
                  school_id: null,
                  expires_at: new Date(Date.now() + 60_000).toISOString(),
                  revoked_at: new Date().toISOString(),
                },
              ],
            };
          })
        )
      );

      const revokedRes = await request(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: validRefresh });
      expect(revokedRes.status).toBe(401);
      expect(revokedRes.body.error.code).toBe('INVALID_REFRESH_TOKEN');
    });

    it('activates an invited primary administrator once and prevents token reuse', async () => {
      const rawInviteToken = 'a'.repeat(32);

      vi.spyOn(dbManager, 'withControlSchema').mockImplementation(async (fn) =>
        fn(
          createMockClient(async (sql) => {
            if (sql.includes('FROM provisioning_jobs pj')) {
              return {
                rows: [
                  {
                    job_id: 'job-1',
                    school_id: 'sch_royal_001',
                    school_name: 'Royal College',
                    school_status: 'ACTIVE',
                    step_payload: {
                      adminInvitation: {
                        email: 'principal@royal.lk',
                        fullName: 'Principal Royal',
                        staffId: 'EMP-ADMIN-001',
                        tokenHash: hashToken(rawInviteToken),
                        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
                        activatedAt: null,
                      },
                    },
                  },
                ],
              };
            }
            if (sql.includes('UPDATE provisioning_jobs')) {
              return { rows: [], rowCount: 1 };
            }
            return { rows: [], rowCount: 1 };
          })
        )
      );

      vi.spyOn(dbManager, 'withSchoolSchema').mockImplementation(async (_schoolId, fn) =>
        fn(
          createMockClient(async (sql) => {
            if (sql.includes('SELECT id, email')) {
              return {
                rows: [
                  {
                    id: 'user-admin-1',
                    email: 'principal@royal.lk',
                    full_name: 'Principal Royal',
                    password_hash: validPasswordHash,
                    is_primary_admin: true,
                    is_active: false,
                  },
                ],
              };
            }
            if (sql.includes('UPDATE users')) {
              return {
                rows: [
                  {
                    id: 'user-admin-1',
                    email: 'principal@royal.lk',
                    full_name: 'Mr. Updated Principal',
                    password_hash: validPasswordHash,
                    is_primary_admin: true,
                    is_active: true,
                  },
                ],
              };
            }
            if (sql.includes('FROM user_roles')) {
              return { rows: [{ role_name: 'Main Administrator', permission_code: null }] };
            }
            return { rows: [], rowCount: 1 };
          })
        )
      );

      const res = await request(app)
        .post('/api/v1/auth/activate')
        .send({
          schoolId: 'sch_royal_001',
          token: rawInviteToken,
          password: 'NewSecurePassword!99',
          fullName: 'Mr. Updated Principal',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.user).toMatchObject({
        email: 'principal@royal.lk',
        fullName: 'Mr. Updated Principal',
        realm: 'SCHOOL',
        schoolId: 'sch_royal_001',
      });
    });
  });
});

