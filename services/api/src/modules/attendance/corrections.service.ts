import type { Request } from 'express';
import { withRequestTenant } from '../../middleware/tenant-context';
import { createHttpError } from '../../utils/http';
import type { ManualCorrectionInput } from './attendance.schema';

interface AttendanceRow {
    id: string;
    student_id: string;
    attendance_date: string;
    status: string;
    remarks: string | null;
}

/**
 * Applies a manual attendance correction to an existing daily_attendance
 * record and writes an immutable audit entry to attendance_corrections.
 */
export async function correctAttendance(
    req: Request,
    attendanceId: string,
    input: ManualCorrectionInput
) {
    const staffId = req.auth?.sub;
    if (!staffId) {
        throw createHttpError(401, 'UNAUTHORIZED', 'Authenticated staff context is required.');
    }

    return withRequestTenant(req, async (client) => {
        const existingRes = await client.query<AttendanceRow>(
            `SELECT id, student_id, attendance_date::text AS attendance_date,
              status::text AS status, remarks
       FROM daily_attendance
       WHERE id = $1
       FOR UPDATE`,
            [attendanceId]
        );

        const existing = existingRes.rows[0] ?? null;
        if (!existing) {
            throw createHttpError(404, 'ATTENDANCE_NOT_FOUND', 'Attendance record not found.');
        }

        if (existing.status === input.status && (existing.remarks ?? null) === (input.remarks ?? null)) {
            throw createHttpError(
                400,
                'NO_CHANGE',
                'The submitted correction does not change the attendance record.'
            );
        }

        const updatedRes = await client.query(
            `UPDATE daily_attendance
       SET status = $1,
           remarks = COALESCE($2, remarks),
           source = 'MANUAL_CORRECTION',
           is_auto_absent = FALSE,
           marked_by_staff_id = $3,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $4
       RETURNING id, student_id AS "studentId",
                 attendance_date AS "attendanceDate",
                 status::text AS status,
                 source::text AS source,
                 remarks,
                 updated_at AS "updatedAt"`,
            [input.status, input.remarks ?? null, staffId, attendanceId]
        );

        const correctionRes = await client.query(
            `INSERT INTO attendance_corrections (
         attendance_id, corrected_by_staff_id,
         previous_status, new_status,
         previous_remarks, new_remarks, reason
       ) VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, corrected_at AS "correctedAt"`,
            [
                attendanceId,
                staffId,
                existing.status,
                input.status,
                existing.remarks,
                input.remarks ?? null,
                input.reason,
            ]
        );

        return {
            attendance: updatedRes.rows[0],
            correction: {
                id: correctionRes.rows[0]?.id,
                correctedAt: correctionRes.rows[0]?.correctedAt,
                previousStatus: existing.status,
                newStatus: input.status,
                reason: input.reason,
                correctedByStaffId: staffId,
            },
        };
    });
}

/**
 * Returns the correction audit trail for a single attendance record.
 */
export async function listCorrections(req: Request, attendanceId: string) {
    return withRequestTenant(req, async (client) => {
        const attendanceCheck = await client.query(
            'SELECT id FROM daily_attendance WHERE id = $1',
            [attendanceId]
        );
        if (attendanceCheck.rows.length === 0) {
            throw createHttpError(404, 'ATTENDANCE_NOT_FOUND', 'Attendance record not found.');
        }

        const result = await client.query(
            `SELECT ac.id,
              ac.previous_status::text AS "previousStatus",
              ac.new_status::text AS "newStatus",
              ac.previous_remarks AS "previousRemarks",
              ac.new_remarks AS "newRemarks",
              ac.reason,
              ac.corrected_by_staff_id AS "correctedByStaffId",
              ac.corrected_at AS "correctedAt"
       FROM attendance_corrections ac
       WHERE ac.attendance_id = $1
       ORDER BY ac.corrected_at DESC`,
            [attendanceId]
        );

        return result.rows;
    });
}