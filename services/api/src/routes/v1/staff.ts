import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { requireRealm } from '../../middleware/authorize';
import { tenantContext } from '../../middleware/tenant-context';
import { parseWithSchema } from '../../modules/auth/auth.schema';
import {
  createStaffSchema,
  listStaffQuerySchema,
  updateStaffRoleSchema,
  updateStaffSchema,
} from '../../modules/school-core/staff.schema';
import {
  createStaff,
  deleteStaff,
  listStaff,
  updateStaff,
  updateStaffRole,
} from '../../modules/school-core/staff.service';
import { asyncHandler, sendSuccess } from '../../utils/http';

const router = Router();

router.use(authenticate, requireRealm('SCHOOL'), tenantContext);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = parseWithSchema(listStaffQuerySchema, req.query);
    const staff = await listStaff(req, query);
    sendSuccess(res, 200, staff);
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(createStaffSchema, req.body);
    const created = await createStaff(req, input);
    sendSuccess(res, 201, created);
  })
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(updateStaffSchema, req.body);
    const updated = await updateStaff(req, String(req.params.id), input);
    sendSuccess(res, 200, updated);
  })
);

router.patch(
  '/:id/role',
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(updateStaffRoleSchema, req.body);
    const updated = await updateStaffRole(req, String(req.params.id), input);
    sendSuccess(res, 200, updated);
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const result = await deleteStaff(req, String(req.params.id));
    sendSuccess(res, 200, result);
  })
);

export default router;
