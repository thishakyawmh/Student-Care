import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { requireRealm } from '../../middleware/authorize';
import { tenantContext } from '../../middleware/tenant-context';
import { parseWithSchema } from '../../modules/auth/auth.schema';
import {
    createNoticeSchema,
    listNoticesQuerySchema,
    updateNoticeSchema,
} from '../../modules/notices/notices.schema';
import {
    createNotice,
    deleteNotice,
    getNoticeById,
    listNotices,
    listNoticeDeliveries,
    updateNotice,
} from '../../modules/notices/notices.service';
import { asyncHandler, sendSuccess } from '../../utils/http';

const router = Router();

router.use(authenticate, requireRealm('SCHOOL'), tenantContext);

router.get(
    '/',
    asyncHandler(async (req, res) => {
        const query = parseWithSchema(listNoticesQuerySchema, req.query);
        const notices = await listNotices(req, query);
        sendSuccess(res, 200, notices);
    })
);

router.get(
    '/:id',
    asyncHandler(async (req, res) => {
        const notice = await getNoticeById(req, String(req.params.id));
        sendSuccess(res, 200, notice);
    })
);

router.post(
    '/',
    asyncHandler(async (req, res) => {
        const input = parseWithSchema(createNoticeSchema, req.body);
        const created = await createNotice(req, input);
        sendSuccess(res, 201, created);
    })
);

router.patch(
    '/:id',
    asyncHandler(async (req, res) => {
        const input = parseWithSchema(updateNoticeSchema, req.body);
        const updated = await updateNotice(req, String(req.params.id), input);
        sendSuccess(res, 200, updated);
    })
);

router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
        const deleted = await deleteNotice(req, String(req.params.id));
        sendSuccess(res, 200, deleted);
    })
);

router.get(
    '/:id/deliveries',
    asyncHandler(async (req, res) => {
        const deliveries = await listNoticeDeliveries(req, String(req.params.id));
        sendSuccess(res, 200, deliveries);
    })
);

export default router;