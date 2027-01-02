import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { requireRealm } from '../../middleware/authorize';
import { listMyChildren } from '../../modules/parent-portal/children.service';
import { asyncHandler, sendSuccess } from '../../utils/http';

const router = Router();

router.use(authenticate, requireRealm('PARENT'));

router.get(
    '/children',
    asyncHandler(async (req, res) => {
        const result = await listMyChildren(req);
        sendSuccess(res, 200, result);
    })
);

export default router;