import type { Request } from 'express';
import { dbManager } from '../../database/connection-manager';
import { createHttpError } from '../../utils/http';
import { verifyParentChildAccess } from './children.service';
import type {
    ParentMonthlyCalendarQuery,
    ParentScanHistoryQuery,
} from './parent-attendance.schema';

function resolveMonth(monthInput?: string): string {
    if (monthInput) {
        return monthInput;
    }
    return new Date().toISOString().slice(0, 7);
}

/**
 * Monthly attendance calendar for a linked child.
 * Requires the parent to have a verified association for that child.
 */
export async function getParentMonthlyCalendar(
    req: Request,
    studentId: string,
    query: ParentMonthlyCalendarQuery
) {
    const parentIdentityId = req.auth?.sub;
    if (!parentIdentityId || req.auth?.realm !== 'PARENT') {
        throw createHttpError(401, 'UNAUTHORIZED', 'Parent authentication context is required.');
    }

    // Enforce parent-child ownership before opening the school schema
    await verifyParentChildAccess(parentIdentityId, query.schoolId, studentId);

    const month = resolveMonth(query.month);
    const [yearStr, monthStr] = month.split('-');
    const year = Number(yearStr);
    const m = Number(monthStr);
    const monthStart = `${month}-01`;
    const nextMonth =
        m === 12
            ? `${year + 1}-01-01`
            : `${year}-${String(m + 1).padStart(2, '0')}-01`;

    return dbManager.withSchoolSchema(query.schoolId, async (client) => {
        const daysRes = await client.query(
            `SELECT attendance_date::text AS "attendanceDate",
              status::text AS status,
              first_in_at AS "firstInAt",
              last_out_at AS "lastOutAt",
              late_minutes AS "lateMinutes",
              remarks
       FROM daily_attendance
       WHERE student_id = $1
         AND attendance_date >= $2
         AND attendance_date < $3
       ORDER BY attendance_date ASC`,
            [studentId, monthStart, nextMonth]
        );

        const summaryRes = await client.query(
            `SELECT COUNT(*)::int AS "totalDays",
              COUNT(*) FILTER (WHERE status = 'PRESENT')::int AS "presentDays",
              COUNT(*) FILTER (WHERE status = 'ABSENT')::int AS "absentDays",
              COUNT(*) FILTER (WHERE status = 'LATE')::int AS "lateDays",
              COUNT(*) FILTER (WHERE status = 'EXCUSED')::int AS "excusedDays",
              COUNT(*) FILTER (WHERE status = 'HALF_DAY')::int AS "halfDays"
       FROM daily_attendance
       WHERE student_id = $1
         AND attendance_date >= $2
         AND attendance_date < $3`,
            [studentId, monthStart, nextMonth]
        );

        return {
            schoolId: query.schoolId,
            studentId,
            month,
            summary: summaryRes.rows[0],
            days: daysRes.rows,
        };
    });
}

/**
 * Gate scan history for a linked child (biometric IN/OUT scans).
 */
export async function getParentScanHistory(
    req: Request,
    studentId: string,
    query: ParentScanHistoryQuery
) {
    const parentIdentityId = req.auth?.sub;
    if (!parentIdentityId || req.auth?.realm !== 'PARENT') {
        throw createHttpError(401, 'UNAUTHORIZED', 'Parent authentication context is required.');
    }

    await verifyParentChildAccess(parentIdentityId, query.schoolId, studentId);

    return dbManager.withSchoolSchema(query.schoolId, async (client) => {
        const conditions: string[] = ['student_id = $1'];
        const params: unknown[] = [studentId];

        if (query.from) {
            params.push(query.from);
            conditions.push(`scanned_at >= $${params.length}::date`);
        }
        if (query.to) {
            params.push(query.to);
            conditions.push(`scanned_at < ($${params.length}::date + INTERVAL '1 day')`);
        }

        const offset = (query.page - 1) * query.limit;
        params.push(query.limit, offset);
        const limitIdx = params.length - 1;
        const offsetIdx = params.length;

        const result = await client.query(
            `SELECT rgs.id,
              rgs.scan_direction::text AS "scanDirection",
              rgs.scanned_at AS "scannedAt",
              rgs.anomaly_flag::text AS "anomalyFlag",
              bd.device_name AS "deviceName",
              bd.location_label AS "locationLabel"
       FROM raw_gate_scans rgs
       JOIN biometric_devices bd ON bd.id = rgs.device_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY rgs.scanned_at DESC
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
            params
        );

        return {
            schoolId: query.schoolId,
            studentId,
            scans: result.rows,
        };
    });
}