import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { requireRealm } from '../../middleware/authorize';
import { listMyChildren } from '../../modules/parent-portal/children.service';
import { asyncHandler, sendSuccess } from '../../utils/http';
import { parseWithSchema } from '../../modules/auth/auth.schema';
import { linkChildSchema } from '../../modules/parent-portal/link-child.schema';
import {
    linkChildToParent,
    unlinkChildFromParent,
} from '../../modules/parent-portal/link-child.service';
import {
    parentMonthlyCalendarQuerySchema,
    parentScanHistoryQuerySchema,
} from '../../modules/parent-portal/parent-attendance.schema';
import {
    getParentMonthlyCalendar,
    getParentScanHistory,
} from '../../modules/parent-portal/parent-attendance.service';
import { z } from 'zod';
import { getParentTermResults } from '../../modules/parent-portal/parent-results.service';
import { getParentNotices } from '../../modules/parent-portal/parent-notices.service';
import {
    listMyParentNotifications,
    markAllParentNotificationsRead,
    markParentNotificationRead,
    registerParentPushToken,
    registerPushTokenSchema,
} from '../../modules/parent-portal/parent-notifications.service';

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

router.delete(
    '/children/:studentId',
    asyncHandler(async (req, res) => {
        const { schoolId } = parseWithSchema(schoolIdQuerySchema, req.query);
        const result = await unlinkChildFromParent(req, String(req.params.studentId), schoolId);
        sendSuccess(res, 200, result, 'Student unlinked from parent account.');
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

const schoolIdQuerySchema = z.object({
    schoolId: z.string().trim().min(3).max(53),
});

router.get(
    '/children/:studentId/results',
    asyncHandler(async (req, res) => {
        const { schoolId } = parseWithSchema(schoolIdQuerySchema, req.query);
        const result = await getParentTermResults(req, String(req.params.studentId), schoolId);
        sendSuccess(res, 200, result);
    })
);

router.get(
    '/children/:studentId/notices',
    asyncHandler(async (req, res) => {
        const { schoolId } = parseWithSchema(schoolIdQuerySchema, req.query);
        const result = await getParentNotices(req, String(req.params.studentId), schoolId);
        sendSuccess(res, 200, result);
    })
);

router.post(
    '/push-token',
    asyncHandler(async (req, res) => {
        const input = parseWithSchema(registerPushTokenSchema, req.body);
        const result = await registerParentPushToken(req, input);
        sendSuccess(res, 200, result);
    })
);

router.get(
    '/notifications',
    asyncHandler(async (req, res) => {
        const limit = Number(req.query.limit) || 30;
        const result = await listMyParentNotifications(req, limit);
        sendSuccess(res, 200, result);
    })
);

router.post(
    '/notifications/read-all',
    asyncHandler(async (req, res) => {
        const result = await markAllParentNotificationsRead(req);
        sendSuccess(res, 200, result);
    })
);

router.post(
    '/notifications/:notificationId/read',
    asyncHandler(async (req, res) => {
        const result = await markParentNotificationRead(req, String(req.params.notificationId));
        sendSuccess(res, 200, result);
    })
);

export default router;