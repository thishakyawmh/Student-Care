import crypto from 'crypto';
import type { Request } from 'express';
import type { PoolClient } from 'pg';
import { env } from '../../config/env';
import { withRequestTenant } from '../../middleware/tenant-context';
import { createHttpError } from '../../utils/http';
import { dispatchGateScanNotifications } from '../notifications/push-dispatcher.service';
import type { IngestScansInput, ListScansQuery, SimulateScanInput } from './scans.schema';

interface AttendanceSettingsRow {
    school_day_start: string;
    school_day_end: string;
    late_threshold_minutes: number;
    attendance_window_start: string;
    attendance_window_end: string;
}

interface StudentLookupRow {
    id: string;
    name: string;
    admission_no: string;
}

interface ScanInsertResult {
    id: string;
    is_duplicate: boolean;
    anomaly_flag: string | null;
}

interface ProcessedAttendanceOutcome {
    attendanceStatus: 'PRESENT' | 'LATE';
    lateMinutes: number;
    totalMinutesPresent: number;
}

function timeToMinutes(timeStr: string): number {
    const [hh, mm] = timeStr.split(':').map(Number);
    return hh * 60 + mm;
}

function getColomboDateString(date: Date): string {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: env.DEFAULT_TIMEZONE || 'Asia/Colombo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(date);
}

function dateToColomboMinutes(date: Date): number {
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: env.DEFAULT_TIMEZONE || 'Asia/Colombo',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    }).formatToParts(date);
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? date.getHours());
    const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? date.getMinutes());
    return hour * 60 + minute;
}

/**
 * Resolves the active student by UUID or fingerprint template/admission fallback.
 */
async function resolveStudent(
    client: PoolClient,
    studentId: string | undefined,
    fingerprintTemplateId: string
): Promise<StudentLookupRow | null> {
    if (studentId) {
        const res = await client.query<StudentLookupRow>(
            'SELECT id, name, admission_no FROM students WHERE id = $1 LIMIT 1',
            [studentId]
        );
        return res.rows[0] ?? null;
    }

    const res = await client.query<StudentLookupRow>(
        'SELECT id, name, admission_no FROM students WHERE admission_no = $1 LIMIT 1',
        [fingerprintTemplateId]
    );
    return res.rows[0] ?? null;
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

    const scanMinutes = dateToColomboMinutes(scannedAt);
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
 * Updates `daily_attendance` and queues tenant-level guardian push records for a processed scan.
 */
async function applyScanToAttendanceAndQueue(
    client: PoolClient,
    params: {
        student: StudentLookupRow;
        scanId: string;
        scanDirection: 'IN' | 'OUT';
        scannedAt: Date;
        settings: AttendanceSettingsRow;
        deviceLabel: string;
    }
): Promise<ProcessedAttendanceOutcome> {
    const { student, scanId, scanDirection, scannedAt, settings, deviceLabel } = params;
    const attendanceDate = getColomboDateString(scannedAt);
    const scanMinutes = dateToColomboMinutes(scannedAt);
    const dayStartMinutes = timeToMinutes(settings.school_day_start);
    const cutoffMinutes = dayStartMinutes + (settings.late_threshold_minutes || 0);
    const computedLateMinutes =
        scanDirection === 'IN' ? Math.max(0, scanMinutes - cutoffMinutes) : 0;
    const arrivalStatus: 'PRESENT' | 'LATE' = computedLateMinutes > 0 ? 'LATE' : 'PRESENT';

    let finalStatus: 'PRESENT' | 'LATE' = arrivalStatus;
    let finalLateMinutes = computedLateMinutes;
    let totalMinutesPresent = 0;

    if (scanDirection === 'IN') {
        const upserted = await client.query<{
            status: string;
            late_minutes: number;
            total_minutes_present: number;
        }>(
            `INSERT INTO daily_attendance (
               student_id, attendance_date, status, source, first_in_at, late_minutes, total_minutes_present
             ) VALUES ($1, $2, $3::attendance_status_enum, 'BIOMETRIC', $4, $5, 0)
             ON CONFLICT (student_id, attendance_date)
             DO UPDATE SET
               first_in_at = COALESCE(LEAST(daily_attendance.first_in_at, EXCLUDED.first_in_at), EXCLUDED.first_in_at),
               status = CASE
                 WHEN daily_attendance.status IN ('ABSENT', 'PRESENT', 'LATE') THEN EXCLUDED.status
                 ELSE daily_attendance.status
               END,
               late_minutes = CASE
                 WHEN daily_attendance.first_in_at IS NULL OR EXCLUDED.first_in_at <= daily_attendance.first_in_at
                   THEN EXCLUDED.late_minutes
                 ELSE daily_attendance.late_minutes
               END,
               updated_at = CURRENT_TIMESTAMP
             RETURNING status::text AS status, late_minutes, total_minutes_present`,
            [student.id, attendanceDate, arrivalStatus, scannedAt.toISOString(), computedLateMinutes]
        );
        const row = upserted.rows[0];
        if (row) {
            finalStatus = row.status === 'LATE' ? 'LATE' : 'PRESENT';
            finalLateMinutes = row.late_minutes ?? computedLateMinutes;
            totalMinutesPresent = row.total_minutes_present ?? 0;
        }
    } else {
        const upserted = await client.query<{
            status: string;
            late_minutes: number;
            total_minutes_present: number;
        }>(
            `INSERT INTO daily_attendance (
               student_id, attendance_date, status, source, last_out_at, total_minutes_present
             ) VALUES ($1, $2, 'PRESENT', 'BIOMETRIC', $3, 0)
             ON CONFLICT (student_id, attendance_date)
             DO UPDATE SET
               last_out_at = GREATEST(COALESCE(daily_attendance.last_out_at, EXCLUDED.last_out_at), EXCLUDED.last_out_at),
               total_minutes_present = CASE
                 WHEN daily_attendance.first_in_at IS NOT NULL THEN
                   GREATEST(
                     0,
                     ROUND(EXTRACT(EPOCH FROM (GREATEST(COALESCE(daily_attendance.last_out_at, EXCLUDED.last_out_at), EXCLUDED.last_out_at) - daily_attendance.first_in_at)) / 60)::int
                   )
                 ELSE daily_attendance.total_minutes_present
               END,
               updated_at = CURRENT_TIMESTAMP
             RETURNING status::text AS status, late_minutes, total_minutes_present`,
            [student.id, attendanceDate, scannedAt.toISOString()]
        );
        const row = upserted.rows[0];
        if (row) {
            finalStatus = row.status === 'LATE' ? 'LATE' : 'PRESENT';
            finalLateMinutes = row.late_minutes ?? 0;
            totalMinutesPresent = row.total_minutes_present ?? 0;
        }
    }

    await client.query(
        `UPDATE raw_gate_scans SET is_processed = TRUE WHERE id = $1`,
        [scanId]
    );

    await client.query(
        `INSERT INTO push_notification_queue (
           recipient_type, recipient_id, payload, status
         )
         SELECT 'PARENT', sg.guardian_id, $2::jsonb, 'SENT'
         FROM student_guardians sg
         WHERE sg.student_id = $1`,
        [
            student.id,
            JSON.stringify({
                type: scanDirection === 'IN' ? 'GATE_ARRIVAL' : 'GATE_DEPARTURE',
                scanId,
                studentId: student.id,
                studentName: student.name,
                admissionNo: student.admission_no,
                scanDirection,
                scannedAt: scannedAt.toISOString(),
                attendanceStatus: finalStatus,
                lateMinutes: finalLateMinutes,
                deviceLabel,
            }),
        ]
    );

    return {
        attendanceStatus: finalStatus,
        lateMinutes: finalLateMinutes,
        totalMinutesPresent,
    };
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
    const schoolId = req.tenant?.schoolId;

    const pendingDispatches: Array<{
        student: StudentLookupRow;
        scanDirection: 'IN' | 'OUT';
        scannedAt: Date;
        outcome: ProcessedAttendanceOutcome;
    }> = [];

    const txResult = await withRequestTenant(req, async (client) => {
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
            const student = await resolveStudent(
                client,
                scan.studentId,
                scan.fingerprintTemplateId
            );
            const studentId = student?.id ?? null;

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

            if (student) {
                const outcome = await applyScanToAttendanceAndQueue(client, {
                    student,
                    scanId: row.id,
                    scanDirection: scan.scanDirection,
                    scannedAt,
                    settings,
                    deviceLabel: device.locationLabel,
                });
                pendingDispatches.push({
                    student,
                    scanDirection: scan.scanDirection,
                    scannedAt,
                    outcome,
                });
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

    if (schoolId && pendingDispatches.length > 0) {
        await Promise.allSettled(
            pendingDispatches.map((item) =>
                dispatchGateScanNotifications({
                    schoolId,
                    studentId: item.student.id,
                    studentName: item.student.name,
                    admissionNo: item.student.admission_no,
                    scanDirection: item.scanDirection,
                    scannedAt: item.scannedAt,
                    attendanceStatus: item.outcome.attendanceStatus,
                    lateMinutes: item.outcome.lateMinutes,
                    deviceLabel: device.locationLabel,
                })
            )
        );
    }

    return txResult;
}

/**
 * Simulates a fingerprint gate scan (`IN` arrival or `OUT` departure) for a student
 * directly from the School Portal when physical biometric hardware is unavailable.
 */
export async function simulateGateScan(req: Request, input: SimulateScanInput) {
    const schoolId = req.tenant?.schoolId;
    if (!schoolId) {
        throw createHttpError(403, 'TENANT_CONTEXT_MISSING', 'School tenant context is required.');
    }

    const scannedAt = input.scannedAt ? new Date(input.scannedAt) : new Date();
    const deviceCode = 'SIM-GATE-01';
    const deviceLabel = 'Virtual Gate Simulator';

    const txData = await withRequestTenant(req, async (client) => {
        const studentRes = await client.query<StudentLookupRow>(
            `SELECT id, name, admission_no
             FROM students
             WHERE id = $1
               AND status = 'ACTIVE'
             LIMIT 1`,
            [input.studentId]
        );
        const student = studentRes.rows[0] ?? null;
        if (!student) {
            throw createHttpError(404, 'STUDENT_NOT_FOUND', 'Active student not found.');
        }

        const simSecretHash = crypto
            .createHash('sha256')
            .update(`sim-${schoolId}-${deviceCode}`)
            .digest('hex');

        const deviceRes = await client.query<{ id: string; location_label: string }>(
            `INSERT INTO biometric_devices (
               device_code, device_name, location_label, block_id, secret_hash, firmware_version, is_active, last_seen_at, last_synced_at
             ) VALUES ($1, $2, $3, 'MAIN_GATE', $4, 'SIM-1.0', TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
             ON CONFLICT (device_code)
             DO UPDATE SET
               is_active = TRUE,
               last_seen_at = CURRENT_TIMESTAMP,
               last_synced_at = CURRENT_TIMESTAMP
             RETURNING id, location_label`,
            [deviceCode, deviceLabel, deviceLabel, simSecretHash]
        );
        const device = deviceRes.rows[0];
        const settings = await getAttendanceSettings(client);
        const seqNo = Date.now() * 100 + crypto.randomInt(0, 100);

        const scanRes = await client.query<{ id: string }>(
            `INSERT INTO raw_gate_scans (
               device_id, student_id, fingerprint_template_id, scan_direction,
               scanned_at, device_sequence_no, is_processed, raw_payload
             ) VALUES ($1, $2, $3, $4, $5, $6, TRUE, $7)
             RETURNING id`,
            [
                device.id,
                student.id,
                student.admission_no,
                input.scanDirection,
                scannedAt.toISOString(),
                seqNo,
                JSON.stringify({
                    simulated: true,
                    triggeredBy: req.auth?.sub ?? 'school-admin',
                    scanDirection: input.scanDirection,
                }),
            ]
        );

        const scanId = scanRes.rows[0].id;
        const outcome = await applyScanToAttendanceAndQueue(client, {
            student,
            scanId,
            scanDirection: input.scanDirection,
            scannedAt,
            settings,
            deviceLabel: device.location_label,
        });

        return {
            student,
            scanId,
            deviceLabel: device.location_label,
            outcome,
        };
    });

    const dispatch = await dispatchGateScanNotifications({
        schoolId,
        studentId: txData.student.id,
        studentName: txData.student.name,
        admissionNo: txData.student.admission_no,
        scanDirection: input.scanDirection,
        scannedAt,
        attendanceStatus: txData.outcome.attendanceStatus,
        lateMinutes: txData.outcome.lateMinutes,
        deviceLabel: txData.deviceLabel,
    });

    return {
        scanId: txData.scanId,
        schoolId,
        studentId: txData.student.id,
        studentName: txData.student.name,
        admissionNo: txData.student.admission_no,
        scanDirection: input.scanDirection,
        scannedAt: scannedAt.toISOString(),
        attendanceStatus: txData.outcome.attendanceStatus,
        lateMinutes: txData.outcome.lateMinutes,
        totalMinutesPresent: txData.outcome.totalMinutesPresent,
        notificationsCreated: dispatch.notificationsCreated,
        pushSentCount: dispatch.pushSentCount,
    };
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