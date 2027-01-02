import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { requireRealm } from '../../middleware/authorize';
import { tenantContext } from '../../middleware/tenant-context';
import { parseWithSchema } from '../../modules/auth/auth.schema';
import {
  bulkPromoteSchema,
  createStudentSchema,
  enrolStudentSchema,
  listStudentsQuerySchema,
  updateStudentSchema,
} from '../../modules/students/students.schema';
import {
  bulkPromoteStudents,
  createStudent,
  deleteStudent,
  enrolStudent,
  getStudentById,
  listStudents,
  updateStudent,
} from '../../modules/students/students.service';
import { asyncHandler, sendSuccess } from '../../utils/http';

const router = Router();

router.use(authenticate, requireRealm('SCHOOL'), tenantContext);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = parseWithSchema(listStudentsQuerySchema, req.query);
    const students = await listStudents(req, query);
    sendSuccess(res, 200, students);
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const student = await getStudentById(req, String(req.params.id));
    sendSuccess(res, 200, student);
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(createStudentSchema, req.body);
    const created = await createStudent(req, input);
    sendSuccess(res, 201, created);
  })
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(updateStudentSchema, req.body);
    const updated = await updateStudent(req, String(req.params.id), input);
    sendSuccess(res, 200, updated);
  })
);

router.post(
  '/promote',
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(bulkPromoteSchema, req.body);
    const result = await bulkPromoteStudents(req, input);
    sendSuccess(res, 200, result);
  })
);

router.post(
  '/:id/enrol',
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(enrolStudentSchema, req.body);
    const enrolled = await enrolStudent(req, String(req.params.id), input);
    sendSuccess(res, 200, enrolled);
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const result = await deleteStudent(req, String(req.params.id));
    sendSuccess(res, 200, result);
  })
);

export default router;
