import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { requireRealm } from '../../middleware/authorize';
import { tenantContext } from '../../middleware/tenant-context';
import { parseWithSchema } from '../../modules/auth/auth.schema';
import {
  createClassStream,
  createClassStreamSchema,
  listClassStreams,
  listDivisions,
  listGrades,
} from '../../modules/academics/classes.service';
import { asyncHandler, sendSuccess } from '../../utils/http';

const router = Router();

router.use(authenticate, requireRealm('SCHOOL'), tenantContext);

router.get(
  '/divisions',
  asyncHandler(async (req, res) => {
    const divisions = await listDivisions(req);
    sendSuccess(res, 200, divisions);
  })
);

router.get(
  '/grades',
  asyncHandler(async (req, res) => {
    const divisionId = typeof req.query.divisionId === 'string' ? req.query.divisionId : undefined;
    const grades = await listGrades(req, divisionId);
    sendSuccess(res, 200, grades);
  })
);

router.get(
  '/classes',
  asyncHandler(async (req, res) => {
    const gradeId = typeof req.query.gradeId === 'string' ? req.query.gradeId : undefined;
    const classes = await listClassStreams(req, gradeId);
    sendSuccess(res, 200, classes);
  })
);

router.post(
  '/classes',
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(createClassStreamSchema, req.body);
    const created = await createClassStream(req, input);
    sendSuccess(res, 201, created);
  })
);

export default router;
