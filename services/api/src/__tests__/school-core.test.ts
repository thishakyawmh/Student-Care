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

describe('Staff Directory Endpoints (/api/v1/staff)', () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  it('GET /api/v1/staff lists staff members', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: 'stf-1',
          name: 'Nimali Fernando',
          email: 'nimali@school.lk',
          role: 'Class Teacher',
          status: 'ACTIVE',
          subjects: ['Mathematics'],
        },
      ],
    });

    const res = await request(app).get('/api/v1/staff');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].name).toBe('Nimali Fernando');
  });

  it('POST /api/v1/staff creates a new staff member', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [] }) // duplicate check
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'stf-2',
            name: 'Kamal Perera',
            email: 'kamal@school.lk',
            role: 'Subject Teacher',
            status: 'ACTIVE',
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] }); // subject insert

    const res = await request(app)
      .post('/api/v1/staff')
      .send({
        name: 'Kamal Perera',
        email: 'kamal@school.lk',
        role: 'Subject Teacher',
        subjects: ['Science'],
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.name).toBe('Kamal Perera');
  });

  it('DELETE /api/v1/staff/:id deletes a staff member', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ id: 'stf-2' }] });

    const res = await request(app).delete('/api/v1/staff/stf-2');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.deleted).toBe(true);
  });

  it('PATCH /api/v1/staff/:id/role updates another staff member role', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: 'stf-2',
          name: 'Kamal Perera',
          email: 'kamal@school.lk',
          role: 'Section Head',
          status: 'ACTIVE',
        },
      ],
    });

    const res = await request(app)
      .patch('/api/v1/staff/stf-2/role')
      .send({ role: 'Section Head' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.role).toBe('Section Head');
  });

  it('PATCH /api/v1/staff/:id/role blocks self-role modification', async () => {
    const res = await request(app)
      .patch('/api/v1/staff/staff-1/role')
      .send({ role: 'Section Head' });

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('SELF_ROLE_MODIFICATION_FORBIDDEN');
  });
});
