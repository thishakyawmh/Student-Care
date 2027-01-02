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

describe('Academics & Assessments Endpoints', () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  it('GET /api/v1/academics/divisions lists divisions', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: 'div-1', name: 'PRIMARY', gradeCount: 5, classCount: 10 }],
    });

    const res = await request(app).get('/api/v1/academics/divisions');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data[0].name).toBe('PRIMARY');
  });

  it('PUT /api/v1/assessments/:id/marks saves decimal marks', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ id: 'ass-1', max_marks: '100.00' }] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'mk-1',
            assessmentId: 'ass-1',
            studentId: '11111111-1111-1111-1111-111111111111',
            marks: 87.5,
            gradeLetter: 'A',
          },
        ],
      });

    const res = await request(app)
      .put('/api/v1/assessments/ass-1/marks')
      .send({
        entries: [
          {
            studentId: '11111111-1111-1111-1111-111111111111',
            marks: 87.5,
          },
        ],
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data[0].marks).toBe(87.5);
    expect(res.body.data[0].gradeLetter).toBe('A');
  });

  it('POST /api/v1/assessments/:id/publish publishes an assessment', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [{ id: 'ass-1', title: 'Term 1 Math', published: true }],
    });

    const res = await request(app).post('/api/v1/assessments/ass-1/publish');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.published).toBe(true);
  });

  it('GET /api/v1/assessments/report-cards/:studentId returns published report card', async () => {
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ id: 'stu-1', admissionNo: 'ADM-2026-001', name: 'Kasun Silva' }],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            assessmentId: 'ass-1',
            title: 'Term 1 Math',
            term: 'Term 1',
            subject: 'Mathematics',
            maxMarks: 100,
            marks: 87.5,
            gradeLetter: 'A',
          },
        ],
      });

    const res = await request(app).get('/api/v1/assessments/report-cards/stu-1');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.student.name).toBe('Kasun Silva');
    expect(res.body.data.results).toHaveLength(1);
  });
});
