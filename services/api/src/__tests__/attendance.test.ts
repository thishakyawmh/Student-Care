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

describe('Attendance Endpoints (/api/v1/attendance)', () => {
    beforeEach(() => {
        mockQuery.mockReset();
    });

    it('GET /api/v1/attendance/daily returns register for a date', async () => {
        mockQuery.mockResolvedValueOnce({
            rows: [
                {
                    studentId: 'stu-1',
                    admissionNo: 'ADM-2026-001',
                    studentName: 'Kasun Silva',
                    status: 'PRESENT',
                    source: 'BIOMETRIC',
                },
            ],
        });

        const res = await request(app).get('/api/v1/attendance/daily?date=2026-01-15');
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.records).toHaveLength(1);
        expect(res.body.data.records[0].status).toBe('PRESENT');
    });

    it('POST /api/v1/attendance/roll-call submits teacher roll call', async () => {
        mockQuery
            .mockResolvedValueOnce({ rows: [{ class_stream_id: '11111111-1111-1111-1111-111111111111', subject_name: null }] })
            .mockResolvedValueOnce({ rows: [{ id: '22222222-2222-2222-2222-222222222222' }] })
            .mockResolvedValueOnce({ rows: [{ id: 'att-1', status: 'PRESENT' }] });

        const res = await request(app)
            .post('/api/v1/attendance/roll-call')
            .send({
                date: '2026-01-15',
                classStreamId: '11111111-1111-1111-1111-111111111111',
                entries: [
                    { studentId: '22222222-2222-2222-2222-222222222222', status: 'PRESENT' },
                ],
            });

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.count).toBe(1);
    });

    it('PATCH /api/v1/attendance/:id/correct logs a correction audit entry', async () => {
        mockQuery
            .mockResolvedValueOnce({
                rows: [
                    {
                        id: 'att-1',
                        student_id: 'stu-1',
                        attendance_date: '2026-01-15',
                        status: 'ABSENT',
                        remarks: null,
                    },
                ],
            })
            .mockResolvedValueOnce({
                rows: [
                    {
                        id: 'att-1',
                        studentId: 'stu-1',
                        attendanceDate: '2026-01-15',
                        status: 'PRESENT',
                        source: 'MANUAL_CORRECTION',
                    },
                ],
            })
            .mockResolvedValueOnce({
                rows: [{ id: 'corr-1', correctedAt: '2026-01-15T10:00:00.000Z' }],
            });

        const res = await request(app)
            .patch('/api/v1/attendance/att-1/correct')
            .send({
                status: 'PRESENT',
                reason: 'Biometric scanner missed the student',
            });

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.correction.previousStatus).toBe('ABSENT');
        expect(res.body.data.correction.newStatus).toBe('PRESENT');
    });

    it('POST /api/v1/attendance/auto-absence/run respects the cutoff time', async () => {
        mockQuery.mockResolvedValueOnce({ rows: [{ auto_absent_cutoff_time: '23:59:00' }] });

        const res = await request(app)
            .post('/api/v1/attendance/auto-absence/run')
            .send({ date: '2026-01-15' });

        expect(res.status).toBe(400);
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('AUTO_ABSENCE_TOO_EARLY');
    });

    it('POST /api/v1/attendance/auto-absence/run marks absent when force is true', async () => {
        mockQuery
            .mockResolvedValueOnce({ rows: [{ auto_absent_cutoff_time: '23:59:00' }] })
            .mockResolvedValueOnce({ rows: [{ id: 'stu-1' }, { id: 'stu-2' }] })
            .mockResolvedValueOnce({ rows: [{ id: 'att-1' }] })
            .mockResolvedValueOnce({ rows: [] });

        const res = await request(app)
            .post('/api/v1/attendance/auto-absence/run')
            .send({ date: '2026-01-15', force: true });

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.markedAbsentCount).toBe(1);
        expect(res.body.data.skippedCount).toBe(1);
    });
});

describe('Biometric Scan Ingestion & Simulator (/api/v1/devices/simulate-scan)', () => {
    beforeEach(() => {
        mockQuery.mockReset();
    });

    it('POST /api/v1/devices/simulate-scan records IN scan, updates attendance, and dispatches alerts', async () => {
        const pushDispatcher = await import('../modules/notifications/push-dispatcher.service');
        vi.spyOn(pushDispatcher, 'dispatchGateScanNotifications').mockResolvedValueOnce({
            recipientsCount: 1,
            notificationsCreated: 1,
            pushSentCount: 0,
        });

        mockQuery
            .mockResolvedValueOnce({
                rows: [{ id: '11111111-1111-1111-1111-111111111111', name: 'Sahan Perera', admission_no: 'AC-2026-G08B-03' }],
            })
            .mockResolvedValueOnce({
                rows: [{ id: 'dev-sim-1', location_label: 'Virtual Gate Simulator' }],
            })
            .mockResolvedValueOnce({
                rows: [{
                    school_day_start: '07:30:00',
                    school_day_end: '13:30:00',
                    late_threshold_minutes: 15,
                    attendance_window_start: '06:30:00',
                    attendance_window_end: '15:00:00',
                }],
            })
            .mockResolvedValueOnce({ rows: [{ id: 'scan-sim-1' }] })
            .mockResolvedValueOnce({ rows: [{ status: 'PRESENT', late_minutes: 0, total_minutes_present: 0 }] })
            .mockResolvedValueOnce({ rows: [] })
            .mockResolvedValueOnce({ rows: [] });

        const res = await request(app)
            .post('/api/v1/devices/simulate-scan')
            .send({
                studentId: '11111111-1111-1111-1111-111111111111',
                scanDirection: 'IN',
                scannedAt: '2026-01-15T07:35:00+05:30',
            });

        expect(res.status).toBe(201);
        expect(res.body.success).toBe(true);
        expect(res.body.data.scanDirection).toBe('IN');
        expect(res.body.data.attendanceStatus).toBe('PRESENT');
        expect(res.body.data.notificationsCreated).toBe(1);
    });
});