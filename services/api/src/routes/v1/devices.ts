import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { requireRealm } from '../../middleware/authorize';
import { tenantContext } from '../../middleware/tenant-context';
import { parseWithSchema } from '../../modules/auth/auth.schema';
import { deviceAuth } from '../../modules/biometrics/device-auth.middleware';
import {
    createDeviceSchema,
    ingestScansSchema,
    listScansQuerySchema,
    updateDeviceSchema,
} from '../../modules/biometrics/scans.schema';
import {
    createDevice,
    ingestScans,
    listDevices,
    listScans,
    updateDevice,
} from '../../modules/biometrics/scans.service';
import { asyncHandler, sendSuccess } from '../../utils/http';

// School-admin device management routes: /api/v1/devices/*
export const devicesAdminRouter = Router();
devicesAdminRouter.use(authenticate, requireRealm('SCHOOL'), tenantContext);

devicesAdminRouter.get(
    '/',
    asyncHandler(async (req, res) => {
        const devices = await listDevices(req);
        sendSuccess(res, 200, devices);
    })
);

devicesAdminRouter.post(
    '/',
    asyncHandler(async (req, res) => {
        const input = parseWithSchema(createDeviceSchema, req.body);
        const created = await createDevice(req, input);
        sendSuccess(res, 201, created);
    })
);

devicesAdminRouter.patch(
    '/:id',
    asyncHandler(async (req, res) => {
        const input = parseWithSchema(updateDeviceSchema, req.body);
        const updated = await updateDevice(req, String(req.params.id), input);
        sendSuccess(res, 200, updated);
    })
);

devicesAdminRouter.get(
    '/scans',
    asyncHandler(async (req, res) => {
        const query = parseWithSchema(listScansQuerySchema, req.query);
        const scans = await listScans(req, query);
        sendSuccess(res, 200, scans);
    })
);

// Device scan ingestion route: /api/v1/device-gate/scans/ingest
// Authenticated by device secret headers (X-School-Id, X-Device-Code, X-Device-Secret).
export const deviceGateRouter = Router();
deviceGateRouter.use(deviceAuth);

deviceGateRouter.post(
    '/scans/ingest',
    asyncHandler(async (req, res) => {
        const input = parseWithSchema(ingestScansSchema, req.body);
        const result = await ingestScans(req, input);
        sendSuccess(res, 200, result);
    })
);