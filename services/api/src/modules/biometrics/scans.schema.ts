import { z } from 'zod';

export const SCAN_DIRECTIONS = ['IN', 'OUT'] as const;
export const ANOMALY_TYPES = [
    'DUPLICATE_SCAN',
    'UNKNOWN_FINGERPRINT',
    'OUTSIDE_WINDOW',
    'UNPAIRED_OUT',
    'UNPAIRED_IN',
    'DEVICE_CLOCK_DRIFT',
] as const;

/**
 * A single raw scan payload sent by a biometric gate device.
 */
export const rawScanEventSchema = z.object({
    deviceSequenceNo: z.coerce.number().int().nonnegative(),
    fingerprintTemplateId: z.string().trim().min(1).max(100),
    scanDirection: z.enum(SCAN_DIRECTIONS),
    scannedAt: z.string().datetime({ offset: true }),
    studentId: z.string().uuid().optional(),
});

/**
 * Batch scan ingestion payload (supports offline-first bulk sync).
 */
export const ingestScansSchema = z.object({
    deviceCode: z.string().trim().min(2).max(50),
    scans: z.array(rawScanEventSchema).min(1).max(500),
});

/**
 * Device registration (created by school admin).
 */
export const createDeviceSchema = z.object({
    deviceCode: z.string().trim().min(2).max(50),
    deviceName: z.string().trim().min(2).max(150),
    locationLabel: z.string().trim().min(2).max(150),
    blockId: z.string().trim().max(50).optional(),
    firmwareVersion: z.string().trim().max(50).optional(),
    ipAddress: z.string().trim().max(45).optional(),
});

export const updateDeviceSchema = z.object({
    deviceName: z.string().trim().min(2).max(150).optional(),
    locationLabel: z.string().trim().min(2).max(150).optional(),
    blockId: z.string().trim().max(50).optional(),
    firmwareVersion: z.string().trim().max(50).optional(),
    isActive: z.boolean().optional(),
});

export const listScansQuerySchema = z.object({
    studentId: z.string().uuid().optional(),
    deviceId: z.string().uuid().optional(),
    from: z.string().datetime({ offset: true }).optional(),
    to: z.string().datetime({ offset: true }).optional(),
    unprocessedOnly: z.coerce.boolean().optional().default(false),
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(200).optional().default(50),
});

export const simulateScanSchema = z.object({
    studentId: z.string().uuid(),
    scanDirection: z.enum(SCAN_DIRECTIONS),
    scannedAt: z.string().datetime({ offset: true }).optional(),
});

export type RawScanEventInput = z.infer<typeof rawScanEventSchema>;
export type IngestScansInput = z.infer<typeof ingestScansSchema>;
export type CreateDeviceInput = z.infer<typeof createDeviceSchema>;
export type UpdateDeviceInput = z.infer<typeof updateDeviceSchema>;
export type ListScansQuery = z.infer<typeof listScansQuerySchema>;
export type SimulateScanInput = z.infer<typeof simulateScanSchema>;