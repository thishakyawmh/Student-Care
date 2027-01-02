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
  updateSchoolAdminPassword,
  updateSchoolAdminPasswordSchema,
  updateSchoolStatus,
  updateSchoolStatusSchema,
} from '../../modules/platform/schools.service';
import {
  auditLogsQuerySchema,
  getPlatformSettings,
  listControlAuditLogs,
  upsertPlatformSetting,
  upsertSettingBodySchema,
} from '../../modules/platform/settings.service';
import {
  createPlatformAdmin,
  createPlatformAdminSchema,
  listCentralParents,
  listParentLinkAudits,
  listPlatformAdmins,
  parentAuditQuerySchema,
  parentListQuerySchema,
  updateCentralParentStatus,
  updateParentStatusSchema,
  updatePlatformAdminAccess,
  updatePlatformAdminAccessSchema,
} from '../../modules/platform/users.service';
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

platformRouter.patch(
  '/schools/:schoolId/admin-password',
  requirePermission('platform:schools:write'),
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(updateSchoolAdminPasswordSchema, req.body);
    const updated = await updateSchoolAdminPassword(
      req.params.schoolId,
      input,
      req.auth!.sub
    );
    sendSuccess(res, 200, updated, 'School administrator password updated.');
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

platformRouter.get(
  '/users',
  requirePermission('platform:users:read'),
  asyncHandler(async (_req, res) => {
    const admins = await listPlatformAdmins();
    sendSuccess(res, 200, admins);
  })
);

platformRouter.post(
  '/users',
  requirePermission('platform:users:write'),
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(createPlatformAdminSchema, req.body);
    const created = await createPlatformAdmin(input, req.auth!.sub);
    sendSuccess(res, 201, created, 'Platform administrator created.');
  })
);

platformRouter.patch(
  '/users/:adminId/access',
  requirePermission('platform:users:write'),
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(updatePlatformAdminAccessSchema, req.body);
    const updated = await updatePlatformAdminAccess(req.params.adminId, input, req.auth!.sub);
    sendSuccess(res, 200, updated, 'Administrator permissions updated.');
  })
);

platformRouter.get(
  '/parents/audits',
  requirePermission('platform:parents:read'),
  asyncHandler(async (req, res) => {
    const query = parseWithSchema(parentAuditQuerySchema, req.query);
    const audits = await listParentLinkAudits(query);
    sendSuccess(res, 200, audits);
  })
);

platformRouter.get(
  '/parents',
  requirePermission('platform:parents:read'),
  asyncHandler(async (req, res) => {
    const query = parseWithSchema(parentListQuerySchema, req.query);
    const parents = await listCentralParents(query);
    sendSuccess(res, 200, parents);
  })
);

platformRouter.patch(
  '/parents/:parentId/status',
  requirePermission('platform:parents:write'),
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(updateParentStatusSchema, req.body);
    const updated = await updateCentralParentStatus(req.params.parentId, input, req.auth!.sub);
    sendSuccess(res, 200, updated, 'Parent account status updated.');
  })
);

platformRouter.get(
  '/settings',
  requirePermission('platform:settings:read'),
  asyncHandler(async (_req, res) => {
    const settings = await getPlatformSettings();
    sendSuccess(res, 200, settings);
  })
);

platformRouter.put(
  '/settings/:settingKey',
  requirePermission('platform:settings:write'),
  asyncHandler(async (req, res) => {
    const body = parseWithSchema(upsertSettingBodySchema, req.body);
    const updated = await upsertPlatformSetting(
      req.params.settingKey,
      body.value,
      req.auth!.sub
    );
    sendSuccess(res, 200, updated, 'Platform setting saved.');
  })
);

platformRouter.get(
  '/audit-logs',
  requirePermission('platform:audit:read'),
  asyncHandler(async (req, res) => {
    const query = parseWithSchema(auditLogsQuerySchema, req.query);
    const logs = await listControlAuditLogs(query);
    sendSuccess(res, 200, logs);
  })
);
