import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockControlQuery = vi.fn();
const mockSchoolQuery = vi.fn();
let currentParentId = 'parent-1';

vi.mock('../middleware/authenticate', () => ({
    authenticate: (req: any, _res: any, next: any) => {
        req.auth = {
            sub: currentParentId,
            realm: 'PARENT',
            role: 'PARENT',
        };
        next();
    },
}));

vi.mock('../middleware/authorize', () => ({
    requireRealm: () => (_req: any, _res: any, next: any) => next(),
    requireRole: () => (_req: any, _res: any, next: any) => next(),
    requirePermission: () => (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../database/connection-manager', () => ({
    dbManager: {
        withControlSchema: async (fn: (client: { query: typeof mockControlQuery }) => Promise<unknown>) =>
            fn({ query: mockControlQuery }),
        withSchoolSchema: async (_schoolId: string, fn: (client: { query: typeof mockSchoolQuery }) => Promise<unknown>) =>
            fn({ query: mockSchoolQuery }),
    },
}));

import { app } from '../app';

describe('Parent Portal Endpoints (/api/v1/parent)', () => {
    beforeEach(() => {
        mockControlQuery.mockReset();
        mockSchoolQuery.mockReset();
        currentParentId = 'parent-1';
    });

    it('GET /api/v1/parent/children resolves cross-school children', async () => {
        mockControlQuery
            .mockResolvedValueOnce({
                rows: [
                    {
                        id: 'assoc-1',
                        parent_identity_id: 'parent-1',
                        school_id: 'sch_test_001',
                        school_student_id: '22222222-2222-2222-2222-222222222222',
                        school_guardian_id: 'grd-1',
                        relationship_type: 'Father',
                        linked_via: 'SELF_VERIFICATION',
                        is_active: true,
                        verified_at: '2026-01-01T00:00:00.000Z',
                    },
                ],
            })
            .mockResolvedValueOnce({
                rows: [
                    {
                        id: 'sch_test_001',
                        name: 'Test College',
                        code: 'TEST',
                        status: 'ACTIVE',
                        schema_name: 'sc_school_sch_test_001',
                    },
                ],
            });

        mockSchoolQuery.mockResolvedValueOnce({
            rows: [
                {
                    id: '22222222-2222-2222-2222-222222222222',
                    admission_no: 'ADM-2026-001',
                    name: 'Kasun Silva',
                    gender: 'MALE',
                    dob: '2015-05-10',
                    class_stream_id: 'cs-1',
                    roll_no: '12',
                    status: 'ACTIVE',
                    section: 'A',
                    grade_name: 'Grade 5',
                },
            ],
        });

        const res = await request(app).get('/api/v1/parent/children');
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.children).toHaveLength(1);
        expect(res.body.data.children[0].student.name).toBe('Kasun Silva');
        expect(res.body.data.children[0].schoolName).toBe('Test College');
    });

    it('POST /api/v1/parent/link-child verifies school + admission + NIC', async () => {
        mockControlQuery
            .mockResolvedValueOnce({
                rows: [
                    { id: 'sch_test_001', name: 'Test College', status: 'ACTIVE', schema_name: 'sc_school_sch_test_001' },
                ],
            })
            .mockResolvedValueOnce({ rows: [] }) // pg_advisory_xact_lock
            .mockResolvedValueOnce({ rows: [] }) // existing association lookup
            .mockResolvedValueOnce({ rows: [{ active_count: 0 }] }) // active parent count < 2
            .mockResolvedValueOnce({ rows: [{ id: 'assoc-2' }] })
            .mockResolvedValueOnce({ rows: [] });

        mockSchoolQuery
            .mockResolvedValueOnce({
                rows: [
                    {
                        id: '22222222-2222-2222-2222-222222222222',
                        admission_no: 'ADM-2026-001',
                        name: 'Kasun Silva',
                    },
                ],
            })
            .mockResolvedValueOnce({
                rows: [{ guardian_id: 'grd-1', relation: 'Father' }],
            });

        const res = await request(app)
            .post('/api/v1/parent/link-child')
            .send({
                schoolId: 'sch_test_001',
                admissionNo: 'ADM-2026-001',
                guardianNic: '901234567V',
                relationshipType: 'Father',
            });

        expect(res.status).toBe(201);
        expect(res.body.success).toBe(true);
        expect(res.body.data.student.name).toBe('Kasun Silva');
        expect(res.body.data.linkedVia).toBe('SELF_VERIFICATION');
    });

    it('POST /api/v1/parent/link-child accepts hyphenated School Code (e.g. COL-ANA-01)', async () => {
        mockControlQuery
            .mockResolvedValueOnce({
                rows: [
                    { id: 'sch_ananda_colombo', name: 'Ananda College Colombo', status: 'ACTIVE', schema_name: 'sc_school_sch_ananda_colombo' },
                ],
            })
            .mockResolvedValueOnce({ rows: [] }) // pg_advisory_xact_lock
            .mockResolvedValueOnce({ rows: [] }) // existing association lookup
            .mockResolvedValueOnce({ rows: [{ active_count: 1 }] }) // 2nd parent allowed
            .mockResolvedValueOnce({ rows: [{ id: 'assoc-3' }] })
            .mockResolvedValueOnce({ rows: [] });

        mockSchoolQuery
            .mockResolvedValueOnce({
                rows: [
                    {
                        id: '33333333-3333-3333-3333-333333333333',
                        admission_no: 'AC-2026-G08B-03',
                        name: 'Sahan Perera',
                    },
                ],
            })
            .mockResolvedValueOnce({
                rows: [{ guardian_id: 'grd-2', relation: 'Father' }],
            });

        const res = await request(app)
            .post('/api/v1/parent/link-child')
            .send({
                schoolId: 'COL-ANA-01',
                admissionNo: 'AC-2026-G08B-03',
                guardianNic: '197812345678',
            });

        expect(res.status).toBe(201);
        expect(res.body.success).toBe(true);
        expect(res.body.data.schoolId).toBe('sch_ananda_colombo');
        expect(res.body.data.schoolName).toBe('Ananda College Colombo');
        expect(res.body.data.student.name).toBe('Sahan Perera');
    });

    it('rejects link-child when NIC does not match any guardian', async () => {
        mockControlQuery.mockResolvedValueOnce({
            rows: [
                { id: 'sch_test_001', name: 'Test College', status: 'ACTIVE', schema_name: 'sc_school_sch_test_001' },
            ],
        });

        mockSchoolQuery
            .mockResolvedValueOnce({
                rows: [
                    {
                        id: '22222222-2222-2222-2222-222222222222',
                        admission_no: 'ADM-2026-001',
                        name: 'Kasun Silva',
                    },
                ],
            })
            .mockResolvedValueOnce({ rows: [] });

        const res = await request(app)
            .post('/api/v1/parent/link-child')
            .send({
                schoolId: 'sch_test_001',
                admissionNo: 'ADM-2026-001',
                guardianNic: '000000000X',
            });

        expect(res.status).toBe(403);
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('GUARDIAN_VERIFICATION_FAILED');
    });

    it('GET /api/v1/parent/children/:studentId/attendance/calendar returns monthly calendar', async () => {
        mockControlQuery
            .mockResolvedValueOnce({
                rows: [
                    {
                        id: 'assoc-1',
                        parent_identity_id: 'parent-1',
                        school_id: 'sch_test_001',
                        school_student_id: '22222222-2222-2222-2222-222222222222',
                        school_guardian_id: 'grd-1',
                        relationship_type: 'Father',
                        linked_via: 'SELF_VERIFICATION',
                        is_active: true,
                        verified_at: '2026-01-01T00:00:00.000Z',
                    },
                ],
            });

        mockSchoolQuery
            .mockResolvedValueOnce({
                rows: [
                    {
                        attendanceDate: '2026-01-02',
                        status: 'PRESENT',
                        firstInAt: '2026-01-02T07:30:00.000Z',
                        lastOutAt: '2026-01-02T13:30:00.000Z',
                        lateMinutes: 0,
                        remarks: null,
                    },
                ],
            })
            .mockResolvedValueOnce({
                rows: [
                    {
                        totalDays: 1,
                        presentDays: 1,
                        absentDays: 0,
                        lateDays: 0,
                        excusedDays: 0,
                        halfDays: 0,
                    },
                ],
            });

        const res = await request(app).get(
            '/api/v1/parent/children/22222222-2222-2222-2222-222222222222/attendance/calendar?schoolId=sch_test_001&month=2026-01'
        );

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.month).toBe('2026-01');
        expect(res.body.data.days).toHaveLength(1);
    });

    it('DELETE /api/v1/parent/children/:studentId unlinks a student from parent account', async () => {
        mockControlQuery
            .mockResolvedValueOnce({ rows: [{ id: 'sch_test_001' }] })
            .mockResolvedValueOnce({
                rows: [{ id: 'assoc-1', school_guardian_id: 'grd-1' }],
            })
            .mockResolvedValueOnce({ rows: [] });

        const res = await request(app).delete(
            '/api/v1/parent/children/22222222-2222-2222-2222-222222222222?schoolId=sch_test_001'
        );

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.unlinked).toBe(true);
        expect(res.body.data.studentId).toBe('22222222-2222-2222-2222-222222222222');
    });

    it('rejects linking a 3rd parent account when student already has 2 active linked parents', async () => {
        currentParentId = 'parent-3';
        mockControlQuery
            .mockResolvedValueOnce({
                rows: [
                    { id: 'sch_test_001', name: 'Test College', status: 'ACTIVE', schema_name: 'sc_school_sch_test_001' },
                ],
            })
            .mockResolvedValueOnce({ rows: [] }) // pg_advisory_xact_lock
            .mockResolvedValueOnce({ rows: [] }) // parent-3 has no existing link
            .mockResolvedValueOnce({ rows: [{ active_count: 2 }] }); // already at max (2)

        mockSchoolQuery
            .mockResolvedValueOnce({
                rows: [
                    {
                        id: '22222222-2222-2222-2222-222222222222',
                        admission_no: 'ADM-2026-001',
                        name: 'Kasun Silva',
                    },
                ],
            })
            .mockResolvedValueOnce({
                rows: [{ guardian_id: 'grd-1', relation: 'Guardian' }],
            });

        const res = await request(app)
            .post('/api/v1/parent/link-child')
            .send({
                schoolId: 'sch_test_001',
                admissionNo: 'ADM-2026-001',
                guardianNic: '901234567V',
            });

        expect(res.status).toBe(409);
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('MAX_PARENTS_REACHED');
    });

    it('rejects re-linking a previously unlinked parent if 2 other parents are now active', async () => {
        currentParentId = 'parent-1';
        mockControlQuery
            .mockResolvedValueOnce({
                rows: [
                    { id: 'sch_test_001', name: 'Test College', status: 'ACTIVE', schema_name: 'sc_school_sch_test_001' },
                ],
            })
            .mockResolvedValueOnce({ rows: [] }) // pg_advisory_xact_lock
            .mockResolvedValueOnce({ rows: [{ id: 'assoc-old', is_active: false }] }) // inactive prior link
            .mockResolvedValueOnce({ rows: [{ active_count: 2 }] }); // 2 active links already

        mockSchoolQuery
            .mockResolvedValueOnce({
                rows: [
                    {
                        id: '22222222-2222-2222-2222-222222222222',
                        admission_no: 'ADM-2026-001',
                        name: 'Kasun Silva',
                    },
                ],
            })
            .mockResolvedValueOnce({
                rows: [{ guardian_id: 'grd-1', relation: 'Father' }],
            });

        const res = await request(app)
            .post('/api/v1/parent/link-child')
            .send({
                schoolId: 'sch_test_001',
                admissionNo: 'ADM-2026-001',
                guardianNic: '901234567V',
            });

        expect(res.status).toBe(409);
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('MAX_PARENTS_REACHED');
    });
});