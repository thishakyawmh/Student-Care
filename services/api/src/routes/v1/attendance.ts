import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { requireRealm } from '../../middleware/authorize';
import { tenantContext } from '../../middleware/tenant-context';
import { parseWithSchema } from '../../modules/auth/auth.schema';
import {
    dailyRegisterQuerySchema,
    monthlyCalendarQuerySchema,
    streamMetricsQuerySchema,
    studentHistoryQuerySchema,
} from '../../modules/attendance/attendance.schema';
import {
    getDailyRegister,
    getMonthlyCalendar,
    getStreamMetrics,
    getStudentHistory,
} from '../../modules/attendance/attendance.service';
import { asyncHandler, sendSuccess } from '../../utils/http';
import { rollCallSubmitSchema } from '../../modules/attendance/attendance.schema';
import { listMyAssignedClasses, submitRollCall } from '../../modules/attendance/roll-call.service';
import { manualCorrectionSchema } from '../../modules/attendance/attendance.schema';
import { correctAttendance, listCorrections } from '../../modules/attendance/corrections.service';
import { runAutoAbsenceForRequest } from '../../modules/attendance/auto-absence.job';

const router = Router();

router.use(authenticate, requireRealm('SCHOOL'), tenantContext);

router.get(
    '/daily',
    asyncHandler(async (req, res) => {
        const query = parseWithSchema(dailyRegisterQuerySchema, req.query);
        const result = await getDailyRegister(req, query);
        sendSuccess(res, 200, result);
    })
);

router.get(
    '/stream-metrics',
    asyncHandler(async (req, res) => {
        const query = parseWithSchema(streamMetricsQuerySchema, req.query);
        const result = await getStreamMetrics(req, query);
        sendSuccess(res, 200, result);
    })
);

router.get(
    '/student/:studentId',
    asyncHandler(async (req, res) => {
        const query = parseWithSchema(studentHistoryQuerySchema, req.query);
        const result = await getStudentHistory(req, String(req.params.studentId), query);
        sendSuccess(res, 200, result);
    })
);

router.get(
    '/calendar/:studentId',
    asyncHandler(async (req, res) => {
        const query = parseWithSchema(monthlyCalendarQuerySchema, req.query);
        const result = await getMonthlyCalendar(req, String(req.params.studentId), query);
        sendSuccess(res, 200, result);
    })
);

router.post(
    '/roll-call',
    asyncHandler(async (req, res) => {
        const input = parseWithSchema(rollCallSubmitSchema, req.body);
        const result = await submitRollCall(req, input);
        sendSuccess(res, 200, result);
    })
);

router.get(
    '/my-classes',
    asyncHandler(async (req, res) => {
        const classes = await listMyAssignedClasses(req);
        sendSuccess(res, 200, classes);
    })
);

router.patch(
    '/:attendanceId/correct',
    asyncHandler(async (req, res) => {
        const input = parseWithSchema(manualCorrectionSchema, req.body);
        const result = await correctAttendance(req, String(req.params.attendanceId), input);
        sendSuccess(res, 200, result);
    })
);

router.get(
    '/:attendanceId/corrections',
    asyncHandler(async (req, res) => {
        const corrections = await listCorrections(req, String(req.params.attendanceId));
        sendSuccess(res, 200, corrections);
    })
);

router.post(
    '/auto-absence/run',
    asyncHandler(async (req, res) => {
        const date = typeof req.body?.date === 'string' ? req.body.date : undefined;
        const force = req.body?.force === true;
        const result = await runAutoAbsenceForRequest(req, date, force);
        sendSuccess(res, 200, result);
    })
);

export default router;