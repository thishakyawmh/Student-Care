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

export default router;