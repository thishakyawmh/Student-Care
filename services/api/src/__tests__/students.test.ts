import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockQuery = vi.fn();
const mockControlQuery = vi.fn();

vi.mock('../database/connection-manager', () => ({
  dbManager: {
    withControlSchema: async (fn: (client: { query: typeof mockControlQuery }) => Promise<unknown>) =>
      fn({ query: mockControlQuery }),
  },
}));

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
import { encryptNic, hashNic } from '../modules/students/nic-crypto.util';

describe('Students Endpoints (/api/v1/students)', () => {
  beforeEach(() => {
    mockQuery.mockReset();
    mockControlQuery.mockReset();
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

  it('DELETE /api/v1/students/:id deletes student and deactivates parent links', async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 'stu-1', admissionNo: 'ADM-2026-001', name: 'Kasun Silva' }],
      })
      .mockResolvedValueOnce({ rows: [] }) // clean raw_gate_scans without template
      .mockResolvedValueOnce({ rows: [] }) // clean student-targeted notices
      .mockResolvedValueOnce({
        rows: [{ id: 'stu-1', admissionNo: 'ADM-2026-001', name: 'Kasun Silva' }],
      });
    mockControlQuery.mockResolvedValueOnce({ rows: [] });

    const res = await request(app).delete('/api/v1/students/stu-1');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.deleted).toBe(true);
    expect(res.body.data.admissionNo).toBe('ADM-2026-001');
  });
});

describe('Guardians Endpoints (/api/v1/guardians) & NIC Crypto', () => {
  beforeEach(() => {
    mockQuery.mockReset();
    mockControlQuery.mockReset();
  });

  it('hashes and encrypts NIC deterministically/securely', () => {
    const hash1 = hashNic(' 901234567v ');
    const hash2 = hashNic('901234567V');
    expect(hash1).toBe(hash2);
    expect(hash1).toHaveLength(64);

    const encrypted = encryptNic('901234567V');
    expect(encrypted.split(':')).toHaveLength(3);
  });

  it('GET /api/v1/guardians lists guardians', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          id: 'grd-1',
          name: 'Sunil Silva',
          phone: '+94771234567',
          relation: 'Father',
          studentName: 'Kasun Silva',
        },
      ],
    });

    const res = await request(app).get('/api/v1/guardians');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].name).toBe('Sunil Silva');
  });

  it('POST /api/v1/guardians creates and links a guardian', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: '11111111-1111-1111-1111-111111111111' }] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'grd-2',
            name: 'Mala Perera',
            phone: '+94779998877',
            appLinked: false,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .post('/api/v1/guardians')
      .send({
        studentId: '11111111-1111-1111-1111-111111111111',
        name: 'Mala Perera',
        phone: '+94779998877',
        nic: '901234567V',
        relation: 'Mother',
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.name).toBe('Mala Perera');
    expect(res.body.data.relation).toBe('Mother');
  });
});
