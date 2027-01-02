import type { Request } from 'express';
import { dbManager } from '../../database/connection-manager';
import { createHttpError } from '../../utils/http';
import { verifyParentChildAccess } from './children.service';

interface ResultRow {
    assessment_id: string;
    title: string;
    term: string;
    subject: string;
    max_marks: string;
    marks: string;
    grade_letter: string | null;
    remarks: string | null;
    published_at: Date | string | null;
}

function toIso(val: Date | string | null | undefined): string | null {
    if (!val) return null;
    return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

/**
 * Returns published term results for a linked child, grouped by term.
 */
export async function getParentTermResults(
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
        const res = await client.query<ResultRow>(
            `SELECT a.id AS assessment_id, a.title, a.term, a.subject,
              a.max_marks::text AS max_marks,
              am.marks::text AS marks,
              am.grade_letter, am.remarks,
              a.published_at
       FROM assessments a
       JOIN assessment_marks am ON am.assessment_id = a.id
       WHERE am.student_id = $1
         AND a.published = TRUE
       ORDER BY a.term ASC, a.subject ASC, a.title ASC`,
            [studentId]
        );

        const byTerm = new Map<string, Array<Record<string, unknown>>>();
        for (const row of res.rows) {
            const list = byTerm.get(row.term) ?? [];
            list.push({
                assessmentId: row.assessment_id,
                title: row.title,
                subject: row.subject,
                maxMarks: Number(row.max_marks),
                marks: Number(row.marks),
                gradeLetter: row.grade_letter,
                remarks: row.remarks,
                publishedAt: toIso(row.published_at),
            });
            byTerm.set(row.term, list);
        }

        const terms = Array.from(byTerm.entries()).map(([term, results]) => ({
            term,
            results,
        }));

        return {
            schoolId,
            studentId,
            terms,
        };
    });
}