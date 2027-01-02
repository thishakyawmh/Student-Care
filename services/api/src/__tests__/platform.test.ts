import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PoolClient } from 'pg';
import { app } from '../app';
import { dbManager } from '../database/connection-manager';
import * as migrator from '../database/migrator';
import { signAccessToken } from '../modules/auth/token.util';
import {
  executeProvisioningJob,
  rollbackFailedProvisioning,
} from '../modules/platform/provisioning.service';

type MockQueryFn = (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; rowCount?: number }>;

function createMockClient(queryHandler: MockQueryFn): PoolClient {
  return {
    query: vi.fn(queryHandler),
  } as unknown as PoolClient;
}

function createPlatformToken(adminId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'): string {
  return signAccessToken({
    sub: adminId,
    realm: 'PLATFORM',
    role: 'SUPER_ADMIN',
    permissions: ['*'],
    email: 'admin@studentcare.lk',
  });
}

describe('Platform Operations, Provisioning Engine & RBAC Routes', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('CREATE SCHEMA Provisioning Worker', () => {
    it('runs CREATE SCHEMA, migrations, verification, and activates school', async () => {
      const executedControlSql: string[] = [];

      vi.spyOn(migrator, 'runTenantMigrations').mockResolvedValueOnce([]);

      vi.spyOn(dbManager, 'withControlSchema').mockImplementation(async (fn) =>
        fn(
          createMockClient(async (sql) => {
            executedControlSql.push(sql);

            if (sql.includes('FROM provisioning_jobs') && sql.includes('WHERE id = $1')) {
              return {
                rows: [
                  {
                    id: 'job-prov-1',
                    school_id: 'sch_ananda_001',
                    server_id: 'srv-1',
                    target_schema_name: 'sc_school_sch_ananda_001',
                    status: 'QUEUED',
                    current_step: 'JOB_INITIALIZED',
                    retry_count: 0,
                    max_retries: 3,
                    step_payload: {
                      adminEmail: 'principal@ananda.lk',
                      adminFullName: 'Principal Ananda',
                    },
                    failure_reason: null,
                    started_at: null,
                    completed_at: null,
                    created_at: new Date().toISOString(),
                  },
                ],
              };
            }

            if (sql.includes('FROM schools') && sql.includes('WHERE id = $1')) {
              return {
                rows: [
                  {
                    id: 'sch_ananda_001',
                    name: 'Ananda College',
                    timezone: 'Asia/Colombo',
                    status: 'PENDING_PROVISION',
                    server_id: 'srv-1',
                    schema_name: 'sc_school_sch_ananda_001',
                  },
                ],
              };
            }

            if (sql.includes("SET status = 'COMPLETED'")) {
              return {
                rows: [
                  {
                    id: 'job-prov-1',
                    school_id: 'sch_ananda_001',
                    server_id: 'srv-1',
                    target_schema_name: 'sc_school_sch_ananda_001',
                    status: 'COMPLETED',
                    current_step: 'TENANT_ACTIVATION',
                    retry_count: 0,
                    max_retries: 3,
                    step_payload: {},
                    failure_reason: null,
                    started_at: new Date().toISOString(),
                    completed_at: new Date().toISOString(),
                    created_at: new Date().toISOString(),
                  },
                ],
              };
            }

            return { rows: [], rowCount: 1 };
          })
        )
      );

      vi.spyOn(dbManager, 'withSchoolSchema').mockImplementation(async (schoolId, fn) => {
        expect(schoolId).toBe('sch_ananda_001');
        return fn(
          createMockClient(async (sql) => {
            if (sql.includes('to_regclass')) {
              return { rows: [{ exists: false }] };
            }
            if (sql.includes('FROM information_schema.schemata')) {
              return { rows: [{ schema_name: 'sc_school_sch_ananda_001' }] };
            }
            if (sql.includes('FROM information_schema.tables')) {
              return { rows: [{ total: '0' }] };
            }
            return { rows: [], rowCount: 0 };
          })
        );
      });

      const result = await executeProvisioningJob('job-prov-1', 'admin-1');

      expect(result.job.status).toBe('COMPLETED');
      expect(result.job.currentStep).toBe('TENANT_ACTIVATION');
      expect(result.activationToken).toEqual(expect.any(String));
      expect(
        executedControlSql.some((s) =>
          s.includes('CREATE SCHEMA IF NOT EXISTS "sc_school_sch_ananda_001"')
        )
      ).toBe(true);
    });

    it('refuses rollback on an ACTIVE school and drops schema cleanly for FAILED pending job', async () => {
      vi.spyOn(dbManager, 'withControlSchema').mockImplementationOnce(async (fn) =>
        fn(
          createMockClient(async () => ({
            rows: [
              {
                id: 'job-active-1',
                school_id: 'sch_royal_001',
                target_schema_name: 'sc_school_sch_royal_001',
                status: 'FAILED',
                current_step: 'SCHEMA_MIGRATION',
                retry_count: 1,
                school_status: 'ACTIVE',
                created_at: new Date().toISOString(),
              },
            ],
          }))
        )
      );

      await expect(rollbackFailedProvisioning('job-active-1', 'admin-1')).rejects.toMatchObject({
        statusCode: 409,
        code: 'CANNOT_ROLLBACK_ACTIVE_SCHOOL',
      });

      const rollbackQueries: string[] = [];
      vi.spyOn(dbManager, 'withControlSchema').mockImplementationOnce(async (fn) =>
        fn(
          createMockClient(async (sql) => {
            rollbackQueries.push(sql);
            if (sql.includes('FROM provisioning_jobs pj')) {
              return {
                rows: [
                  {
                    id: 'job-failed-1',
                    school_id: 'sch_temp_001',
                    target_schema_name: 'sc_school_sch_temp_001',
                    status: 'FAILED',
                    current_step: 'FAILED_NEEDS_CLEANUP',
                    retry_count: 3,
                    school_status: 'PENDING_PROVISION',
                    created_at: new Date().toISOString(),
                  },
                ],
              };
            }
            if (sql.includes("SET status = 'ROLLED_BACK'")) {
              return {
                rows: [
                  {
                    id: 'job-failed-1',
                    school_id: 'sch_temp_001',
                    target_schema_name: 'sc_school_sch_temp_001',
                    status: 'ROLLED_BACK',
                    current_step: 'FAILED_NEEDS_CLEANUP',
                    retry_count: 3,
                    failure_reason: null,
                    created_at: new Date().toISOString(),
                    completed_at: new Date().toISOString(),
                  },
                ],
              };
            }
            return { rows: [], rowCount: 1 };
          })
        )
      );

      const rolledBack = await rollbackFailedProvisioning('job-failed-1', 'admin-1');
      expect(rolledBack.status).toBe('ROLLED_BACK');
      expect(
        rollbackQueries.some((q) => q.includes('DROP SCHEMA IF EXISTS "sc_school_sch_temp_001" CASCADE'))
      ).toBe(true);
    });
  });

  describe('Platform HTTP Endpoints (/api/v1/platform/*)', () => {
    it('GET /api/v1/platform/dashboard aggregates national KPIs and 9 provinces', async () => {
      vi.spyOn(dbManager, 'withControlSchema').mockImplementation(async (fn) =>
        fn(
          createMockClient(async (sql) => {
            if (sql.includes('FROM schools')) {
              return {
                rows: [
                  {
                    id: 'sch_royal_001',
                    province: 'Western Province',
                    status: 'ACTIVE',
                    schema_name: 'sc_school_sch_royal_001',
                  },
                  {
                    id: 'sch_trinity_001',
                    province: 'Central',
                    status: 'PENDING_PROVISION',
                    schema_name: 'sc_school_sch_trinity_001',
                  },
                ],
              };
            }
            if (sql.includes('FROM central_parent_identities')) {
              return { rows: [{ total_parents: '10', linked_parents: '8' }] };
            }
            if (sql.includes('FROM provisioning_jobs')) {
              return { rows: [{ active_jobs: '1', failed_jobs: '0' }] };
            }
            if (sql.includes('FROM control_audit_logs')) {
              return { rows: [] };
            }
            if (sql.includes('FROM information_schema.tables')) {
              return { rows: [{ table_schema: 'sc_school_sch_royal_001' }] };
            }
            return { rows: [] };
          })
        )
      );

      vi.spyOn(dbManager, 'withSchoolSchema').mockImplementation(async (_schoolId, fn) =>
        fn(
          createMockClient(async () => ({
            rows: [{ total: '1200', active: '1180' }],
          }))
        )
      );

      const res = await request(app)
        .get('/api/v1/platform/dashboard')
        .set('Authorization', `Bearer ${createPlatformToken()}`);

      expect(res.status).toBe(200);
      expect(res.body.data.kpis).toMatchObject({
        totalSchools: 2,
        activeSchools: 1,
        pendingSchools: 1,
        totalStudents: 1200,
        activeStudents: 1180,
        totalParents: 10,
        linkedParents: 8,
        linkedParentsPercentage: 80,
      });
      expect(res.body.data.provinces).toHaveLength(9);
      const western = res.body.data.provinces.find(
        (p: { province: string }) => p.province === 'Western'
      );
      expect(western).toMatchObject({
        province: 'Western',
        schoolCount: 1,
        studentCount: 1200,
        percentage: 100,
      });
      expect(res.body.data.attendanceTrend).toHaveLength(5);
      expect(
        res.body.data.attendanceTrend.some(
          (p: { label: string }) => p.label === 'Sat' || p.label === 'Sun'
        )
      ).toBe(false);
      expect(res.body.data.kpis.averageAttendanceToday).toBe(0);
    });

    it('aggregates daily_attendance Mon-Fri trend and today attendance rate', async () => {
      const todayColombo = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Colombo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());

      vi.spyOn(dbManager, 'withControlSchema').mockImplementation(async (fn) =>
        fn(
          createMockClient(async (sql) => {
            if (sql.includes('FROM schools')) {
              return {
                rows: [
                  {
                    id: 'sch_royal_001',
                    province: 'Western',
                    status: 'ACTIVE',
                    schema_name: 'sc_school_sch_royal_001',
                  },
                ],
              };
            }
            if (sql.includes('FROM central_parent_identities')) {
              return { rows: [{ total_parents: '20', linked_parents: '15' }] };
            }
            if (sql.includes('FROM provisioning_jobs')) {
              return { rows: [{ active_jobs: '0', failed_jobs: '0' }] };
            }
            if (sql.includes('FROM control_audit_logs')) {
              return { rows: [] };
            }
            if (sql.includes('FROM information_schema.tables')) {
              return {
                rows: [
                  { table_schema: 'sc_school_sch_royal_001', table_name: 'students' },
                  { table_schema: 'sc_school_sch_royal_001', table_name: 'daily_attendance' },
                ],
              };
            }
            return { rows: [] };
          })
        )
      );

      vi.spyOn(dbManager, 'withSchoolSchema').mockImplementation(async (_schoolId, fn) =>
        fn(
          createMockClient(async (sql) => {
            if (sql.includes('FROM students')) {
              return { rows: [{ total: '500', active: '495' }] };
            }
            if (sql.includes('FROM daily_attendance')) {
              return {
                rows: [
                  {
                    date_str: todayColombo,
                    present_count: '450',
                    total_marked: '500',
                  },
                ],
              };
            }
            return { rows: [] };
          })
        )
      );

      const res = await request(app)
        .get('/api/v1/platform/dashboard')
        .set('Authorization', `Bearer ${createPlatformToken()}`);

      expect(res.status).toBe(200);
      expect(res.body.data.kpis.averageAttendanceToday).toBe(90);
      expect(res.body.data.kpis.linkedParentsPercentage).toBe(75);
      expect(res.body.data.attendanceTrend).toHaveLength(5);
      expect(
        res.body.data.attendanceTrend.every(
          (p: { label: string }) => p.label !== 'Sat' && p.label !== 'Sun'
        )
      ).toBe(true);
    });

    it('validates status transitions on PATCH /api/v1/platform/schools/:schoolId/status', async () => {
      vi.spyOn(dbManager, 'withControlSchema').mockImplementationOnce(async (fn) =>
        fn(
          createMockClient(async () => ({
            rows: [{ status: 'ACTIVE' }],
          }))
        )
      );

      const invalidRes = await request(app)
        .patch('/api/v1/platform/schools/sch_royal_001/status')
        .set('Authorization', `Bearer ${createPlatformToken()}`)
        .send({ status: 'PENDING_PROVISION' });

      expect(invalidRes.status).toBe(400);
      expect(invalidRes.body.error.code).toBe('INVALID_STATUS_TRANSITION');
    });

    it('blocks self-modification on PATCH /api/v1/platform/users/:adminId/access', async () => {
      const adminId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

      const res = await request(app)
        .patch(`/api/v1/platform/users/${adminId}/access`)
        .set('Authorization', `Bearer ${createPlatformToken(adminId)}`)
        .send({ isActive: false });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('SELF_MODIFICATION_FORBIDDEN');
    });

    it('validates and saves settings via PUT /api/v1/platform/settings/:settingKey', async () => {
      const badKeyRes = await request(app)
        .put('/api/v1/platform/settings/INVALID$KEY')
        .set('Authorization', `Bearer ${createPlatformToken()}`)
        .send({ value: { enabled: true } });

      expect(badKeyRes.status).toBe(400);
      expect(badKeyRes.body.error.code).toBe('INVALID_SETTING_KEY');

      vi.spyOn(dbManager, 'withControlSchema').mockImplementationOnce(async (fn) =>
        fn(
          createMockClient(async (sql) => {
            if (sql.includes('INSERT INTO platform_settings')) {
              return {
                rows: [
                  {
                    setting_key: 'system.maintenance',
                    setting_value: { enabled: true },
                    updated_by: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
                    updated_at: new Date().toISOString(),
                  },
                ],
              };
            }
            return { rows: [], rowCount: 1 };
          })
        )
      );

      const okRes = await request(app)
        .put('/api/v1/platform/settings/system.maintenance')
        .set('Authorization', `Bearer ${createPlatformToken()}`)
        .send({ value: { enabled: true } });

      expect(okRes.status).toBe(200);
      expect(okRes.body.data).toMatchObject({
        settingKey: 'system.maintenance',
        settingValue: { enabled: true },
      });
    });
  });
});

