import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { requireRealm } from '../../middleware/authorize';
import { tenantContext } from '../../middleware/tenant-context';
import { parseWithSchema } from '../../modules/auth/auth.schema';
import {
    getSchoolSettings,
    updateSchoolSettings,
    updateSchoolSettingsSchema,
} from '../../modules/school-core/settings.service';
import { asyncHandler, sendSuccess } from '../../utils/http';

const router = Router();

router.use(authenticate, requireRealm('SCHOOL'), tenantContext);

router.get(
    '/',
    asyncHandler(async (req, res) => {
        const settings = await getSchoolSettings(req);
        sendSuccess(res, 200, settings);
    })
);

router.patch(
    '/',
    asyncHandler(async (req, res) => {
        const input = parseWithSchema(updateSchoolSettingsSchema, req.body);
        const updated = await updateSchoolSettings(req, input);
        sendSuccess(res, 200, updated);
    })
);

export default router;