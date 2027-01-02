import type { Request } from 'express';
import { withRequestTenant } from '../../middleware/tenant-context';
import { createHttpError } from '../../utils/http';
import type { RollCallSubmitInput } from './attendance.schema';

interface ClassAssignmentRow {
    class_stream_id: string;
    subject_name: string | null;
}

/**
 * Submits a teacher roll call for a specific class stream and date.
 *
 * Authorization:
 * - The authenticated staff member (req.auth.sub) must be either the
 *   class teacher of the class stream OR have a staff_class_assignments
 *   row for that class stream.
 */
export async function submitRollCall(req: Request, input: RollCallSubmitInput) {
    const staffId = req.auth?.sub;
    if (!staffId) {
        throw createHttpError(401, 'UNAUTHORIZED', 'Authenticated staff context is required.');
    }

    return withRequestTenant(req, async (client) => {
        // Verify the teacher is assigned to this class stream.
        const assignmentRes = await client.query<ClassAssignmentRow>(
            `SELECT cs.id AS class_stream_id, sca.subject_name
       FROM class_streams cs
       LEFT JOIN staff_class_assignments sca
         ON sca.class_stream_id = cs.id AND sca.staff_id = $2
       WHERE cs.id = $1
         AND (cs.class_teacher_id = $2 OR sca.id IS NOT NULL)
       LIMIT 1`,
            [input.classStreamId, staffId]
        );

        if (assignmentRes.rows.length === 0) {
            throw createHttpError(
                403,
                'ROLL_CALL_FORBIDDEN',
                'You are not assigned to this class stream.'
            );
        }

        // Validate that all submitted students belong to this class stream.
        const studentIds = input.entries.map((e) => e.studentId);
        const studentCheck = await client.query<{ id: string }>(
            `SELECT id FROM students
       WHERE id = ANY($1::uuid[])
         AND class_stream_id = $2
         AND status = 'ACTIVE'`,
            [studentIds, input.classStreamId]
        );

        if (studentCheck.rows.length !== studentIds.length) {
            throw createHttpError(
                400,
                'INVALID_ROLL_CALL_STUDENTS',
                'One or more students do not belong to the specified class stream or are not active.'
            );
        }

        const upserted: Array<{ studentId: string; status: string }> = [];

        for (const entry of input.entries) {
            const res = await client.query<{ id: string; status: string }>(
                `INSERT INTO daily_attendance (
           student_id, attendance_date, status, source,
           is_auto_absent, marked_by_staff_id, remarks
         ) VALUES ($1, $2, $3, 'ROLL_CALL', FALSE, $4, $5)
         ON CONFLICT (student_id, attendance_date)
         DO UPDATE SET
           status = EXCLUDED.status,
           source = 'ROLL_CALL',
           is_auto_absent = FALSE,
           marked_by_staff_id = EXCLUDED.marked_by_staff_id,
           remarks = EXCLUDED.remarks,
           updated_at = CURRENT_TIMESTAMP
         RETURNING id, status::text AS status`,
                [
                    entry.studentId,
                    input.date,
                    entry.status,
                    staffId,
                    entry.remarks ?? null,
                ]
            );

            upserted.push({ studentId: entry.studentId, status: res.rows[0]?.status ?? entry.status });
        }

        return {
            date: input.date,
            classStreamId: input.classStreamId,
            submittedByStaffId: staffId,
            count: upserted.length,
            entries: upserted,
        };
    });
}

/**
 * Returns the class streams a teacher is assigned to (for roll-call UI).
 */
export async function listMyAssignedClasses(req: Request) {
    const staffId = req.auth?.sub;
    if (!staffId) {
        throw createHttpError(401, 'UNAUTHORIZED', 'Authenticated staff context is required.');
    }

    return withRequestTenant(req, async (client) => {
        const result = await client.query(
            `SELECT DISTINCT cs.id AS "classStreamId",
              g.name AS "gradeName", cs.section,
              cs.class_teacher_id = $1 AS "isClassTeacher"
       FROM class_streams cs
       JOIN grades g ON g.id = cs.grade_id
       LEFT JOIN staff_class_assignments sca ON sca.class_stream_id = cs.id
       WHERE cs.class_teacher_id = $1 OR sca.staff_id = $1
       ORDER BY g.name ASC, cs.section ASC`,
            [staffId]
        );

        return result.rows;
    });
}