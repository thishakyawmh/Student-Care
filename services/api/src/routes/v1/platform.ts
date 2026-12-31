import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/authenticate';
import { requirePermission, requireRealm } from '../../middleware/authorize';
import { parseWithSchema } from '../../modules/auth/auth.schema';
import { getPlatformDashboardOverview } from '../../modules/platform/platform-dashboard.service';
import {
  listProvisioningJobs,
  retryProvisioningJob,
  rollbackFailedProvisioning,
} from '../../modules/platform/provisioning.service';
import {
  createSchoolSchema,
  getSchoolById,
  listSchools,
  registerAndProvisionSchool,
  schoolListQuerySchema,
  updateSchoolStatus,
  updateSchoolStatusSchema,
} from '../../modules/platform/schools.service';
import { asyncHandler, sendSuccess } from '../../utils/http';

export const platformRouter = Router();

// All platform routes require a verified PLATFORM-realm JWT.
platformRouter.use(authenticate, requireRealm('PLATFORM'));

platformRouter.get(
  '/dashboard',
  requirePermission('platform:dashboard:read'),
  asyncHandler(async (_req, res) => {
    const overview = await getPlatformDashboardOverview();
    sendSuccess(res, 200, overview);
  })
);

platformRouter.get(
  '/schools',
  requirePermission('platform:schools:read'),
  asyncHandler(async (req, res) => {
    const filters = parseWithSchema(schoolListQuerySchema, req.query);
    const schools = await listSchools(filters);
    sendSuccess(res, 200, schools);
  })
);

platformRouter.post(
  '/schools',
  requirePermission('platform:schools:write'),
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(createSchoolSchema, req.body);
    const result = await registerAndProvisionSchool(input, req.auth!.sub);
    sendSuccess(res, 201, result, 'School registered successfully.');
  })
);

platformRouter.get(
  '/schools/:schoolId',
  requirePermission('platform:schools:read'),
  asyncHandler(async (req, res) => {
    const detail = await getSchoolById(req.params.schoolId);
    sendSuccess(res, 200, detail);
  })
);

platformRouter.patch(
  '/schools/:schoolId/status',
  requirePermission('platform:schools:write'),
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(updateSchoolStatusSchema, req.body);
    const updated = await updateSchoolStatus(req.params.schoolId, input, req.auth!.sub);
    sendSuccess(res, 200, updated, 'School status updated.');
  })
);

const provisioningJobsQuerySchema = z.object({
  schoolId: z.string().trim().optional(),
  status: z
    .enum(['QUEUED', 'IN_PROGRESS', 'COMPLETED', 'FAILED', 'ROLLED_BACK'])
    .optional(),
});

platformRouter.get(
  '/provisioning/jobs',
  requirePermission('platform:provisioning:read'),
  asyncHandler(async (req, res) => {
    const filters = parseWithSchema(provisioningJobsQuerySchema, req.query);
    const jobs = await listProvisioningJobs(filters);
    sendSuccess(res, 200, jobs);
  })
);

platformRouter.post(
  '/provisioning/jobs/:jobId/retry',
  requirePermission('platform:provisioning:write'),
  asyncHandler(async (req, res) => {
    const result = await retryProvisioningJob(req.params.jobId, req.auth!.sub);
    sendSuccess(res, 200, result, 'Provisioning job retried.');
  })
);

platformRouter.post(
  '/provisioning/jobs/:jobId/rollback',
  requirePermission('platform:provisioning:write'),
  asyncHandler(async (req, res) => {
    const job = await rollbackFailedProvisioning(req.params.jobId, req.auth!.sub);
    sendSuccess(res, 200, job, 'Failed provisioning job rolled back.');
  })
);
