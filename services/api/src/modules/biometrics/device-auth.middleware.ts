import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { dbManager } from '../../database/connection-manager';
import { createHttpError } from '../../utils/http';
import type { TenantContext } from '../../middleware/tenant-context';

export interface AuthenticatedDevice {
    id: string;
    deviceCode: string;
    deviceName: string;
    locationLabel: string;
    blockId: string | null;
    schoolId: string;
}

// Augment Express Request with the authenticated device context.
declare global {
    // eslint-disable-next-line @typescript-eslint/no-namespace
    namespace Express {
        interface Request {
            device?: AuthenticatedDevice;
        }
    }
}

interface DeviceRow {
    id: string;
    device_code: string;
    device_name: string;
    location_label: string;
    block_id: string | null;
    secret_hash: string;
    is_active: boolean;
}

interface ControlSchoolRow {
    id: string;
    status: string;
    schema_name: string;
}

/**
 * Hashes a raw device secret with SHA-256 for constant-time comparison.
 */
export function hashDeviceSecret(secret: string): string {
    return crypto.createHash('sha256').update(secret).digest('hex');
}

/**
 * Verifies a presented device secret against the stored hash in
 * constant time.
 */
export function verifyDeviceSecret(presented: string, storedHash: string): boolean {
    const presentedHash = hashDeviceSecret(presented);
    const a = Buffer.from(presentedHash, 'utf8');
    const b = Buffer.from(storedHash, 'utf8');
    if (a.length !== b.length) {
        return false;
    }
    return crypto.timingSafeEqual(a, b);
}

/**
 * Resolves the tenant context for a device request using the
 * `X-School-Id` header (configured once per physical device).
 */
async function resolveDeviceTenant(schoolId: string): Promise<TenantContext> {
    const trimmed = schoolId.trim();
    if (!trimmed) {
        throw createHttpError(400, 'SCHOOL_ID_REQUIRED', 'X-School-Id header is required.');
    }

    let schemaName: string;
    try {
        schemaName = dbManager.getSchoolSchemaName(trimmed);
    } catch {
        throw createHttpError(400, 'INVALID_SCHOOL_ID', 'Invalid school identifier.');
    }

    const school = await dbManager.withControlSchema(async (client) => {
        const res = await client.query<ControlSchoolRow>(
            `SELECT id, status, schema_name FROM schools WHERE id = $1 LIMIT 1`,
            [trimmed]
        );
        return res.rows[0] ?? null;
    });

    if (!school) {
        throw createHttpError(404, 'SCHOOL_NOT_FOUND', `School '${trimmed}' was not found.`);
    }

    if (school.status !== 'ACTIVE') {
        throw createHttpError(403, 'SCHOOL_NOT_ACTIVE', `School tenant '${trimmed}' is ${school.status}.`);
    }

    if (school.schema_name !== schemaName) {
        throw createHttpError(500, 'TENANT_SCHEMA_MISMATCH', 'School registry schema configuration mismatch.');
    }

    return {
        schoolId: trimmed,
        schemaName,
        withSchema: <T>(fn: (client: import('pg').PoolClient) => Promise<T>): Promise<T> =>
            dbManager.withSchoolSchema(trimmed, fn),
    };
}

/**
 * Express middleware that authenticates a biometric gate device using
 * `X-School-Id`, `X-Device-Code`, and `X-Device-Secret` headers.
 *
 * On success it attaches both `req.tenant` and `req.device` so downstream
 * routes can use `withRequestTenant` / `req.tenant.withSchema`.
 */
export function deviceAuth(req: Request, _res: Response, next: NextFunction): void {
    void (async () => {
        try {
            const schoolId = req.header('X-School-Id');
            const deviceCode = req.header('X-Device-Code');
            const deviceSecret = req.header('X-Device-Secret');

            if (!schoolId) {
                throw createHttpError(400, 'SCHOOL_ID_REQUIRED', 'Missing X-School-Id header.');
            }
            if (!deviceCode || !deviceSecret) {
                throw createHttpError(
                    401,
                    'DEVICE_AUTH_MISSING',
                    'Missing X-Device-Code or X-Device-Secret header.'
                );
            }

            const tenant = await resolveDeviceTenant(schoolId);
            req.tenant = tenant;

            const device = await tenant.withSchema(async (client) => {
                const res = await client.query<DeviceRow>(
                    `SELECT id, device_code, device_name, location_label, block_id,
                  secret_hash, is_active
           FROM biometric_devices
           WHERE device_code = $1
           LIMIT 1`,
                    [deviceCode]
                );
                return res.rows[0] ?? null;
            });

            if (!device || !device.is_active) {
                throw createHttpError(
                    401,
                    'DEVICE_UNAUTHORIZED',
                    'Unknown or inactive biometric device.'
                );
            }

            if (!verifyDeviceSecret(deviceSecret, device.secret_hash)) {
                throw createHttpError(401, 'DEVICE_UNAUTHORIZED', 'Invalid device secret.');
            }

            req.device = {
                id: device.id,
                deviceCode: device.device_code,
                deviceName: device.device_name,
                locationLabel: device.location_label,
                blockId: device.block_id,
                schoolId: tenant.schoolId,
            };

            // Best-effort update of last_seen_at
            await tenant.withSchema(async (client) => {
                await client.query(
                    `UPDATE biometric_devices
           SET last_seen_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
                    [device.id]
                );
            });

            next();
        } catch (err) {
            next(err);
        }
    })();
}