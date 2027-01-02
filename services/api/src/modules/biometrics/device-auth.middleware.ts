import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { dbManager } from '../../database/connection-manager';
import { createHttpError } from '../../utils/http';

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
 * Express middleware that authenticates a biometric gate device using
 * `X-Device-Code` and `X-Device-Secret` headers.
 *
 * The device row is looked up inside the request's tenant schema
 * (req.tenant.withSchema). The caller must mount tenantContext before
 * this middleware.
 */
export function deviceAuth(req: Request, _res: Response, next: NextFunction): void {
    void (async () => {
        try {
            const deviceCode = req.header('X-Device-Code');
            const deviceSecret = req.header('X-Device-Secret');

            if (!deviceCode || !deviceSecret) {
                throw createHttpError(
                    401,
                    'DEVICE_AUTH_MISSING',
                    'Missing X-Device-Code or X-Device-Secret header.'
                );
            }

            if (!req.tenant) {
                throw createHttpError(
                    500,
                    'TENANT_CONTEXT_REQUIRED',
                    'Tenant context is required for device authentication.'
                );
            }

            const device = await req.tenant.withSchema(async (client) => {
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
                throw createHttpError(
                    401,
                    'DEVICE_UNAUTHORIZED',
                    'Invalid device secret.'
                );
            }

            req.device = {
                id: device.id,
                deviceCode: device.device_code,
                deviceName: device.device_name,
                locationLabel: device.location_label,
                blockId: device.block_id,
                schoolId: req.tenant.schoolId,
            };

            // Best-effort update of last_seen_at
            await req.tenant.withSchema(async (client) => {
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