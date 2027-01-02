import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { requireRealm } from '../../middleware/authorize';
import { listMyChildren } from '../../modules/parent-portal/children.service';
import { asyncHandler, sendSuccess } from '../../utils/http';
import { parseWithSchema } from '../../modules/auth/auth.schema';
import { linkChildSchema } from '../../modules/parent-portal/link-child.schema';
import { linkChildToParent } from '../../modules/parent-portal/link-child.service';
import {
    parentMonthlyCalendarQuerySchema,
    parentScanHistoryQuerySchema,
} from '../../modules/parent-portal/parent-attendance.schema';
import {
    getParentMonthlyCalendar,
    getParentScanHistory,
} from '../../modules/parent-portal/parent-attendance.service';

const router = Router();

router.use(authenticate, requireRealm('PARENT'));

router.get(
    '/children',
    asyncHandler(async (req, res) => {
        const result = await listMyChildren(req);
        sendSuccess(res, 200, result);
    })
);

router.post(
    '/link-child',
    asyncHandler(async (req, res) => {
        const input = parseWithSchema(linkChildSchema, req.body);
        const result = await linkChildToParent(req, input);
        sendSuccess(res, 201, result);
    })
);

router.get(
    '/children/:studentId/attendance/calendar',
    asyncHandler(async (req, res) => {
        const query = parseWithSchema(parentMonthlyCalendarQuerySchema, req.query);
        const result = await getParentMonthlyCalendar(req, String(req.params.studentId), query);
        sendSuccess(res, 200, result);
    })
);

router.get(
    '/children/:studentId/scans',
    asyncHandler(async (req, res) => {
        const query = parseWithSchema(parentScanHistoryQuerySchema, req.query);
        const result = await getParentScanHistory(req, String(req.params.studentId), query);
        sendSuccess(res, 200, result);
    })
);

export default router;