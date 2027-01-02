import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { requireRealm } from '../../middleware/authorize';
import { tenantContext } from '../../middleware/tenant-context';
import { parseWithSchema } from '../../modules/auth/auth.schema';
import {
  createAndLinkGuardian,
  createGuardianSchema,
  listGuardians,
  listGuardiansQuerySchema,
} from '../../modules/students/guardians.service';
import { asyncHandler, sendSuccess } from '../../utils/http';

const router = Router();

router.use(authenticate, requireRealm('SCHOOL'), tenantContext);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = parseWithSchema(listGuardiansQuerySchema, req.query);
    const guardians = await listGuardians(req, query);
    sendSuccess(res, 200, guardians);
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(createGuardianSchema, req.body);
    const created = await createAndLinkGuardian(req, input);
    sendSuccess(res, 201, created);
  })
);

export default router;
