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

describe('Students Endpoints (/api/v1/students)', () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  it('GET /api/v1/students lists students', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: 'stu-1',
          admissionNo: 'ADM-2026-001',
          name: 'Kasun Silva',
          gender: 'MALE',
          status: 'ACTIVE',
        },
      ],
    });

    const res = await request(app).get('/api/v1/students');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].admissionNo).toBe('ADM-2026-001');
  });

  it('POST /api/v1/students admits a new student', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [] }) // duplicate check
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'stu-2',
            admissionNo: 'ADM-2026-002',
            name: 'Amaya Perera',
            gender: 'FEMALE',
            status: 'ACTIVE',
          },
        ],
      });

    const res = await request(app)
      .post('/api/v1/students')
      .send({
        admissionNo: 'ADM-2026-002',
        name: 'Amaya Perera',
        gender: 'FEMALE',
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.name).toBe('Amaya Perera');
  });

  it('PATCH /api/v1/students/:id updates student status', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: 'stu-1',
          admissionNo: 'ADM-2026-001',
          name: 'Kasun Silva',
          status: 'TRANSFERRED',
        },
      ],
    });

    const res = await request(app)
      .patch('/api/v1/students/stu-1')
      .send({ status: 'TRANSFERRED' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('TRANSFERRED');
  });
});
