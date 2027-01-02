import type { Request } from 'express';
import { withRequestTenant } from '../../middleware/tenant-context';
import { createHttpError } from '../../utils/http';
import type { IngestScansInput, ListScansQuery } from './scans.schema';
import type { PoolClient } from 'pg';

interface DeviceRow {
    id: string;
    device_code: string;
    location_label: string;
}

interface AttendanceSettingsRow {
    school_day_start: string;
    school_day_end: string;
    late_threshold_minutes: number;
    attendance_window_start: string;
    attendance_window_end: string;
}

interface StudentLookupRow {
    id: string;
}

interface ScanInsertResult {
    id: string;
    is_duplicate: boolean;
    anomaly_flag: string | null;
}

function timeToMinutes(timeStr: string): number {
    const [hh, mm] = timeStr.split(':').map(Number);
    return hh * 60 + mm;
}

function dateToLocalMinutes(date: Date): number {
    return date.getHours() * 60 + date.getMinutes();
}

/**
 * Resolves the active student by fingerprint template id.
 * In this schema the student's UUID is expected to be supplied either
 * directly (studentId) or resolved externally via the device bridge.
 */
async function resolveStudentId(
    client: PoolClient,
    studentId: string | undefined,
    fingerprintTemplateId: string
): Promise<string | null> {
    if (studentId) {
        const res = await client.query<StudentLookupRow>(
            'SELECT id FROM students WHERE id = $1 LIMIT 1',
            [studentId]
        );
        return res.rows[0]?.id ?? null;
    }

    // Fallback: try matching admission_no against the template id
    const res = await client.query<StudentLookupRow>(
        'SELECT id FROM students WHERE admission_no = $1 LIMIT 1',
        [fingerprintTemplateId]
    );
    return res.rows[0]?.id ?? null;
}

/**
 * Ensures a singleton attendance_settings row exists and returns it.
 */
async function getAttendanceSettings(
    client: PoolClient
): Promise<AttendanceSettingsRow> {
    const res = await client.query<AttendanceSettingsRow>(
        `SELECT school_day_start::text, school_day_end::text,
            late_threshold_minutes,
            attendance_window_start::text, attendance_window_end::text
     FROM attendance_settings
     LIMIT 1`
    );
    if (res.rows.length > 0) {
        return res.rows[0];
    }

    // Default fallback (no row yet)
    return {
        school_day_start: '07:30:00',
        school_day_end: '13:30:00',
        late_threshold_minutes: 15,
        attendance_window_start: '06:30:00',
        attendance_window_end: '15:00:00',
    };
}

/**
 * Evaluates an anomaly for a given scan.
 */
function evaluateAnomaly(params: {
    scannedAt: Date;
    now: Date;
    settings: AttendanceSettingsRow;
    studentId: string | null;
}): string | null {
    const { scannedAt, now, settings, studentId } = params;

    if (!studentId) {
        return 'UNKNOWN_FINGERPRINT';
    }

    const scanMinutes = dateToLocalMinutes(scannedAt);
    const windowStart = timeToMinutes(settings.attendance_window_start);
    const windowEnd = timeToMinutes(settings.attendance_window_end);

    if (scanMinutes < windowStart || scanMinutes > windowEnd) {
        return 'OUTSIDE_WINDOW';
    }

    // Device clock drift: more than 10 minutes ahead of server time
    if (scannedAt.getTime() - now.getTime() > 10 * 60 * 1000) {
        return 'DEVICE_CLOCK_DRIFT';
    }

    return null;
}

/**
 * Ingests a batch of raw scans from an authenticated biometric device.
 * Idempotent on (device_id, device_sequence_no).
 */
export async function ingestScans(req: Request, input: IngestScansInput) {
    if (!req.device) {
        throw createHttpError(401, 'DEVICE_NOT_AUTHENTICATED', 'Device context missing.');
    }
    const device = req.device;

    return withRequestTenant(req, async (client) => {
        const settings = await getAttendanceSettings(client);
        const now = new Date();

        const results: Array<{
            deviceSequenceNo: number;
            status: 'INSERTED' | 'DUPLICATE';
            scanId?: string;
            anomalyFlag?: string | null;
        }> = [];

        let insertedCount = 0;
        let duplicateCount = 0;

        for (const scan of input.scans) {
            const scannedAt = new Date(scan.scannedAt);
            const studentId = await resolveStudentId(
                client,
                scan.studentId,
                scan.fingerprintTemplateId
            );

            const anomalyFlag = evaluateAnomaly({
                scannedAt,
                now,
                settings,
                studentId,
            });

            // Idempotent insert on (device_id, device_sequence_no)
            const insertRes = await client.query<ScanInsertResult>(
                `INSERT INTO raw_gate_scans (
           device_id, student_id, fingerprint_template_id, scan_direction,
           scanned_at, device_sequence_no, anomaly_flag, raw_payload
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (device_id, device_sequence_no) DO NOTHING
         RETURNING id, is_duplicate, anomaly_flag`,
                [
                    device.id,
                    studentId,
                    scan.fingerprintTemplateId,
                    scan.scanDirection,
                    scannedAt.toISOString(),
                    scan.deviceSequenceNo,
                    anomalyFlag,
                    JSON.stringify(scan),
                ]
            );

            if (insertRes.rows.length === 0) {
                duplicateCount += 1;
                results.push({
                    deviceSequenceNo: scan.deviceSequenceNo,
                    status: 'DUPLICATE',
                });
                continue;
            }

            insertedCount += 1;
            const row = insertRes.rows[0];

            if (anomalyFlag) {
                await client.query(
                    `INSERT INTO attendance_anomalies (raw_scan_id, student_id, anomaly_type, details)
           VALUES ($1, $2, $3, $4)`,
                    [row.id, studentId, anomalyFlag, `Detected during ingestion at ${now.toISOString()}`]
                );
            }

            // Update daily attendance summary when student is known and not anomalous-outside-window
            if (studentId) {
                const attendanceDate = scannedAt.toISOString().slice(0, 10);
                if (scan.scanDirection === 'IN') {
                    await client.query(
                        `INSERT INTO daily_attendance (
               student_id, attendance_date, status, source, first_in_at, total_minutes_present
             ) VALUES ($1, $2, 'PRESENT', 'BIOMETRIC', $3, 0)
             ON CONFLICT (student_id, attendance_date)
             DO UPDATE SET
               first_in_at = LEAST(daily_attendance.first_in_at, EXCLUDED.first_in_at),
               status = CASE WHEN daily_attendance.status = 'ABSENT' THEN 'PRESENT' ELSE daily_attendance.status END,
               updated_at = CURRENT_TIMESTAMP`,
                        [studentId, attendanceDate, scannedAt.toISOString()]
                    );
                } else {
                    await client.query(
                        `INSERT INTO daily_attendance (
               student_id, attendance_date, status, source, last_out_at, total_minutes_present
             ) VALUES ($1, $2, 'PRESENT', 'BIOMETRIC', $3, 0)
             ON CONFLICT (student_id, attendance_date)
             DO UPDATE SET
               last_out_at = GREATEST(COALESCE(daily_attendance.last_out_at, EXCLUDED.last_out_at), EXCLUDED.last_out_at),
               updated_at = CURRENT_TIMESTAMP`,
                        [studentId, attendanceDate, scannedAt.toISOString()]
                    );
                }
            }

            results.push({
                deviceSequenceNo: scan.deviceSequenceNo,
                status: 'INSERTED',
                scanId: row.id,
                anomalyFlag,
            });
        }

        // Update device sync timestamp
        await client.query(
            `UPDATE biometric_devices
       SET last_synced_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
            [device.id]
        );

        return {
            deviceCode: device.deviceCode,
            insertedCount,
            duplicateCount,
            results,
        };
    });
}

/**
 * Lists raw gate scans for admin review.
 */
export async function listScans(req: Request, query: ListScansQuery) {
    return withRequestTenant(req, async (client) => {
        const conditions: string[] = [];
        const params: unknown[] = [];

        if (query.studentId) {
            params.push(query.studentId);
            conditions.push(`student_id = $${params.length}`);
        }
        if (query.deviceId) {
            params.push(query.deviceId);
            conditions.push(`device_id = $${params.length}`);
        }
        if (query.from) {
            params.push(query.from);
            conditions.push(`scanned_at >= $${params.length}`);
        }
        if (query.to) {
            params.push(query.to);
            conditions.push(`scanned_at <= $${params.length}`);
        }
        if (query.unprocessedOnly) {
            conditions.push(`is_processed = FALSE`);
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const offset = (query.page - 1) * query.limit;
        params.push(query.limit, offset);
        const limitIdx = params.length - 1;
        const offsetIdx = params.length;

        const result = await client.query(
            `SELECT id, device_id AS "deviceId", student_id AS "studentId",
              scan_direction AS "scanDirection", scanned_at AS "scannedAt",
              is_duplicate AS "isDuplicate", anomaly_flag AS "anomalyFlag",
              device_sequence_no AS "deviceSequenceNo"
       FROM raw_gate_scans
       ${whereClause}
       ORDER BY scanned_at DESC
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
            params
        );

        return result.rows;
    });
}

/**
 * Lists biometric devices for admin.
 */
export async function listDevices(req: Request) {
    return withRequestTenant(req, async (client) => {
        const result = await client.query(
            `SELECT id, device_code AS "deviceCode", device_name AS "deviceName",
              location_label AS "locationLabel", block_id AS "blockId",
              is_active AS "isActive", last_seen_at AS "lastSeenAt",
              last_synced_at AS "lastSyncedAt", created_at AS "createdAt"
       FROM biometric_devices
       ORDER BY device_name ASC`
        );
        return result.rows;
    });
}

/**
 * Registers a new biometric device and returns its one-time secret.
 */
export async function createDevice(req: Request, input: {
    deviceCode: string;
    deviceName: string;
    locationLabel: string;
    blockId?: string;
    firmwareVersion?: string;
    ipAddress?: string;
}) {
    return withRequestTenant(req, async (client) => {
        const existing = await client.query(
            'SELECT id FROM biometric_devices WHERE device_code = $1',
            [input.deviceCode]
        );
        if (existing.rows.length > 0) {
            throw createHttpError(409, 'DEVICE_EXISTS', 'A device with this code already exists.');
        }

        const crypto = await import('crypto');
        const rawSecret = crypto.randomBytes(24).toString('hex');
        const secretHash = crypto.createHash('sha256').update(rawSecret).digest('hex');

        const inserted = await client.query(
            `INSERT INTO biometric_devices (
         device_code, device_name, location_label, block_id,
         secret_hash, firmware_version, ip_address
       ) VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, device_code AS "deviceCode", device_name AS "deviceName",
                 location_label AS "locationLabel", block_id AS "blockId",
                 is_active AS "isActive", created_at AS "createdAt"`,
            [
                input.deviceCode,
                input.deviceName,
                input.locationLabel,
                input.blockId ?? null,
                secretHash,
                input.firmwareVersion ?? null,
                input.ipAddress ?? null,
            ]
        );

        return {
            device: inserted.rows[0],
            deviceSecret: rawSecret,
        };
    });
}

/**
 * Updates a biometric device (name, location, active status).
 */
export async function updateDevice(req: Request, deviceId: string, input: {
    deviceName?: string;
    locationLabel?: string;
    blockId?: string;
    firmwareVersion?: string;
    isActive?: boolean;
}) {
    return withRequestTenant(req, async (client) => {
        const updated = await client.query(
            `UPDATE biometric_devices
       SET device_name = COALESCE($1, device_name),
           location_label = COALESCE($2, location_label),
           block_id = COALESCE($3, block_id),
           firmware_version = COALESCE($4, firmware_version),
           is_active = COALESCE($5, is_active),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $6
       RETURNING id, device_code AS "deviceCode", device_name AS "deviceName",
                 location_label AS "locationLabel", block_id AS "blockId",
                 is_active AS "isActive", updated_at AS "updatedAt"`,
            [
                input.deviceName ?? null,
                input.locationLabel ?? null,
                input.blockId ?? null,
                input.firmwareVersion ?? null,
                input.isActive ?? null,
                deviceId,
            ]
        );

        if (updated.rows.length === 0) {
            throw createHttpError(404, 'DEVICE_NOT_FOUND', 'Device not found.');
        }

        return updated.rows[0];
    });
}