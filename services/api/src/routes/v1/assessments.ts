import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { requireRealm } from '../../middleware/authorize';
import { tenantContext } from '../../middleware/tenant-context';
import { parseWithSchema } from '../../modules/auth/auth.schema';
import {
  createAssessment,
  createAssessmentSchema,
  deleteAssessment,
  getAssessmentMarksBySubject,
  getAssessmentSubjects,
  getClassStreamMarks,
  listAssessments,
  updateAssessment,
  updateAssessmentSchema,
  upsertAssessmentMarks,
  upsertMarksSchema,
} from '../../modules/academics/assessments.service';
import {
  getStudentReportCard,
  publishAssessment,
} from '../../modules/academics/report-cards.service';
import { asyncHandler, sendSuccess } from '../../utils/http';

const router = Router();

router.use(authenticate, requireRealm('SCHOOL'), tenantContext);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const term = typeof req.query.term === 'string' ? req.query.term : undefined;
    const assessments = await listAssessments(req, term);
    sendSuccess(res, 200, assessments);
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(createAssessmentSchema, req.body);
    const created = await createAssessment(req, input);
    sendSuccess(res, 201, created);
  })
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(updateAssessmentSchema, req.body);
    const updated = await updateAssessment(req, String(req.params.id), input);
    sendSuccess(res, 200, updated);
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const deleted = await deleteAssessment(req, String(req.params.id));
    sendSuccess(res, 200, deleted);
  })
);

router.get(
  '/class/:classStreamId/marks',
  asyncHandler(async (req, res) => {
    const term = typeof req.query.term === 'string' ? req.query.term : 'Term 1';
    const marks = await getClassStreamMarks(req, String(req.params.classStreamId), term);
    sendSuccess(res, 200, marks);
  })
);

router.get(
  '/:id/subjects',
  asyncHandler(async (req, res) => {
    const subjects = await getAssessmentSubjects(req, String(req.params.id));
    sendSuccess(res, 200, subjects);
  })
);

router.get(
  '/:id/marks',
  asyncHandler(async (req, res) => {
    const subject = typeof req.query.subject === 'string' ? req.query.subject : 'General';
    const marks = await getAssessmentMarksBySubject(req, String(req.params.id), subject);
    sendSuccess(res, 200, marks);
  })
);

router.put(
  '/:id/marks',
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(upsertMarksSchema, req.body);
    const saved = await upsertAssessmentMarks(req, String(req.params.id), input);
    sendSuccess(res, 200, saved);
  })
);

router.post(
  '/:id/publish',
  asyncHandler(async (req, res) => {
    const published = await publishAssessment(req, String(req.params.id));
    sendSuccess(res, 200, published);
  })
);

router.get(
  '/report-cards/:studentId',
  asyncHandler(async (req, res) => {
    const term = typeof req.query.term === 'string' ? req.query.term : undefined;
    const reportCard = await getStudentReportCard(req, String(req.params.studentId), term);
    sendSuccess(res, 200, reportCard);
  })
);

export default router;
