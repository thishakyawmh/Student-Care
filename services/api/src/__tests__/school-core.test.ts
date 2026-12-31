import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockQuery = vi.fn();

vi.mock('../middleware/authenticate', () => ({
  authenticate: (req: any, _res: any, next: any) => {
    req.auth = {
      sub: 'staff-1',
      realm: 'SCHOOL',
      schoolId: 'sch_test_001',
      role: 'SCHOOL_ADMIN',
    };
    next();
  },
}));

vi.mock('../middleware/authorize', () => ({
  requireRealm: () => (_req: any, _res: any, next: any) => next(),
  requireRole: () => (_req: any, _res: any, next: any) => next(),
  requirePermission: () => (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../middleware/tenant-context', () => ({
  tenantContext: (req: any, _res: any, next: any) => {
    req.tenant = { schoolId: 'sch_test_001' };
    next();
  },
  withRequestTenant: async (_req: any, fn: (client: { query: typeof mockQuery }) => Promise<unknown>) =>
    fn({ query: mockQuery }),
}));

import { app } from '../app';

describe('School Settings Endpoints (/api/v1/school-settings)', () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  it('GET /api/v1/school-settings returns school settings', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: 'set-1',
          schoolName: 'Royal College Colombo',
          schoolCode: 'RCC-001',
          principalName: 'Dr. A. Perera',
          email: 'info@rcc.lk',
          phone: '+94112345678',
          rollCallCutoff: '08:00:00',
          autoPushEnabled: true,
          timezone: 'Asia/Colombo',
        },
      ],
    });

    const res = await request(app).get('/api/v1/school-settings');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.schoolName).toBe('Royal College Colombo');
  });

  it('PATCH /api/v1/school-settings updates school settings', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: 'set-1',
          schoolName: 'Royal College Colombo',
          schoolCode: 'RCC-001',
          principalName: 'Dr. B. Silva',
          email: 'info@rcc.lk',
          phone: '+94112345678',
          rollCallCutoff: '08:15:00',
          autoPushEnabled: false,
          timezone: 'Asia/Colombo',
        },
      ],
    });

    const res = await request(app)
      .patch('/api/v1/school-settings')
      .send({ principalName: 'Dr. B. Silva', rollCallCutoff: '08:15:00', autoPushEnabled: false });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.principalName).toBe('Dr. B. Silva');
    expect(res.body.data.autoPushEnabled).toBe(false);
  });
});
