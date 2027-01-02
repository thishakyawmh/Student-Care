import type { Request } from 'express';
import { dbManager } from '../../database/connection-manager';
import { createHttpError } from '../../utils/http';
import { verifyParentChildAccess } from './children.service';

interface NoticeRow {
    id: string;
    title: string;
    body: string;
    priority: string;
    target_type: string;
    target_grade_id: string | null;
    target_class_stream_id: string | null;
    target_student_id: string | null;
    published_at: Date | string | null;
    expires_at: Date | string | null;
    created_at: Date | string;
    grade_id: string | null;
    class_stream_id: string | null;
}

function toIso(val: Date | string | null | undefined): string | null {
    if (!val) return null;
    return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

/**
 * Returns published notices relevant to a linked child:
 * - ALL notices
 * - notices targeting the child's GRADE
 * - notices targeting the child's CLASS_STREAM
 * - notices targeting the child directly
 */
export async function getParentNotices(
    req: Request,
    studentId: string,
    schoolId: string
) {
    const parentIdentityId = req.auth?.sub;
    if (!parentIdentityId || req.auth?.realm !== 'PARENT') {
        throw createHttpError(401, 'UNAUTHORIZED', 'Parent authentication context is required.');
    }

    await verifyParentChildAccess(parentIdentityId, schoolId, studentId);

    return dbManager.withSchoolSchema(schoolId, async (client) => {
        // Resolve the child's grade_id and class_stream_id once
        const studentRes = await client.query<{ grade_id: string | null; class_stream_id: string | null }>(
            `SELECT cs.grade_id, st.class_stream_id
       FROM students st
       LEFT JOIN class_streams cs ON cs.id = st.class_stream_id
       WHERE st.id = $1
       LIMIT 1`,
            [studentId]
        );
        const student = studentRes.rows[0];
        if (!student) {
            throw createHttpError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
        }

        const res = await client.query<NoticeRow>(
            `SELECT n.id, n.title, n.body, n.priority::text AS priority,
              n.target_type::text AS target_type,
              n.target_grade_id, n.target_class_stream_id, n.target_student_id,
              n.published_at, n.expires_at, n.created_at,
              $2::uuid AS grade_id, $3::uuid AS class_stream_id
       FROM notices n
       WHERE n.status = 'PUBLISHED'
         AND (n.expires_at IS NULL OR n.expires_at > CURRENT_TIMESTAMP)
         AND (
           n.target_type = 'ALL'
           OR (n.target_type = 'GRADE' AND n.target_grade_id = $2::uuid)
           OR (n.target_type = 'CLASS_STREAM' AND n.target_class_stream_id = $3::uuid)
           OR (n.target_type = 'STUDENT' AND n.target_student_id = $1)
         )
       ORDER BY
         CASE n.priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'NORMAL' THEN 2 ELSE 3 END,
         n.published_at DESC NULLS LAST`,
            [studentId, student.grade_id, student.class_stream_id]
        );

        const notices = res.rows.map((row) => ({
            id: row.id,
            title: row.title,
            body: row.body,
            priority: row.priority,
            targetType: row.target_type,
            publishedAt: toIso(row.published_at),
            expiresAt: toIso(row.expires_at),
            createdAt: toIso(row.created_at),
        }));

        return {
            schoolId,
            studentId,
            notices,
        };
    });
}