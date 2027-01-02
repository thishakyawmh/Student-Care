import type { Request } from 'express';
import { withRequestTenant } from '../../middleware/tenant-context';
import type {
    AcademicSummaryQuery,
    AttendanceSummaryQuery,
} from './reports.schema';

function escapeCsvValue(value: unknown): string {
    if (value === null || value === undefined) {
        return '';
    }
    const str = String(value);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}

function toCsv(headers: string[], rows: Array<Record<string, unknown>>): string {
    const headerLine = headers.map(escapeCsvValue).join(',');
    const dataLines = rows.map((row) =>
        headers.map((h) => escapeCsvValue(row[h])).join(',')
    );
    return [headerLine, ...dataLines].join('\n');
}

/**
 * Institutional attendance summary for a date range:
 * - Overall present/absent/late counts and attendance rate
 * - Per-grade breakdown
 */
export async function getAttendanceSummary(
    req: Request,
    query: AttendanceSummaryQuery
) {
    return withRequestTenant(req, async (client) => {
        const params: unknown[] = [query.from, query.to];
        const gradeFilter = query.gradeId ? `AND cs.grade_id = $3` : '';
        if (query.gradeId) {
            params.push(query.gradeId);
        }

        const overallRes = await client.query(
            `SELECT COUNT(da.id)::int AS "totalRecords",
              COUNT(*) FILTER (WHERE da.status = 'PRESENT')::int AS "presentCount",
              COUNT(*) FILTER (WHERE da.status = 'ABSENT')::int AS "absentCount",
              COUNT(*) FILTER (WHERE da.status = 'LATE')::int AS "lateCount",
              COUNT(*) FILTER (WHERE da.status = 'EXCUSED')::int AS "excusedCount",
              COUNT(*) FILTER (WHERE da.status = 'HALF_DAY')::int AS "halfDayCount",
              CASE WHEN COUNT(da.id) = 0 THEN 0
                   ELSE ROUND(
                     (COUNT(*) FILTER (WHERE da.status IN ('PRESENT', 'LATE')))::numeric
                     / COUNT(da.id)::numeric * 100, 2
                   )
              END AS "attendanceRate"
       FROM daily_attendance da
       JOIN students st ON st.id = da.student_id
       LEFT JOIN class_streams cs ON cs.id = st.class_stream_id
       WHERE da.attendance_date >= $1
         AND da.attendance_date <= $2
         ${gradeFilter}`,
            params
        );

        const gradeRes = await client.query(
            `SELECT g.id AS "gradeId", g.name AS "gradeName",
              COUNT(da.id)::int AS "totalRecords",
              COUNT(*) FILTER (WHERE da.status = 'PRESENT')::int AS "presentCount",
              COUNT(*) FILTER (WHERE da.status = 'ABSENT')::int AS "absentCount",
              COUNT(*) FILTER (WHERE da.status = 'LATE')::int AS "lateCount",
              CASE WHEN COUNT(da.id) = 0 THEN 0
                   ELSE ROUND(
                     (COUNT(*) FILTER (WHERE da.status IN ('PRESENT', 'LATE')))::numeric
                     / COUNT(da.id)::numeric * 100, 2
                   )
              END AS "attendanceRate"
       FROM daily_attendance da
       JOIN students st ON st.id = da.student_id
       JOIN class_streams cs ON cs.id = st.class_stream_id
       JOIN grades g ON g.id = cs.grade_id
       WHERE da.attendance_date >= $1
         AND da.attendance_date <= $2
         ${gradeFilter}
       GROUP BY g.id, g.name, g.level
       ORDER BY g.level ASC`,
            params
        );

        const summary = {
            from: query.from,
            to: query.to,
            overall: overallRes.rows[0],
            byGrade: gradeRes.rows,
        };

        if (query.format === 'csv') {
            const csv = toCsv(
                ['gradeName', 'totalRecords', 'presentCount', 'absentCount', 'lateCount', 'attendanceRate'],
                gradeRes.rows.map((r) => ({ ...r }))
            );
            return { format: 'csv', csv, summary };
        }

        return { format: 'json', summary };
    });
}

/**
 * Academic summary based on published assessment marks:
 * - Per grade + term + subject averages
 */
export async function getAcademicSummary(
    req: Request,
    query: AcademicSummaryQuery
) {
    return withRequestTenant(req, async (client) => {
        const conditions: string[] = ['a.published = TRUE'];
        const params: unknown[] = [];

        if (query.academicYearId) {
            params.push(query.academicYearId);
            conditions.push(`a.academic_year_id = $${params.length}`);
        }
        if (query.gradeId) {
            params.push(query.gradeId);
            conditions.push(`a.grade_id = $${params.length}`);
        }
        if (query.term) {
            params.push(query.term);
            conditions.push(`a.term = $${params.length}`);
        }

        const result = await client.query(
            `SELECT g.id AS "gradeId", g.name AS "gradeName",
              a.term, a.subject,
              COUNT(am.id)::int AS "marksCount",
              ROUND(AVG(am.marks)::numeric, 2) AS "averageMarks",
              ROUND(
                (AVG(am.marks) / NULLIF(a.max_marks, 0) * 100)::numeric,
                2
              ) AS "averagePercentage"
       FROM assessments a
       JOIN grades g ON g.id = a.grade_id
       LEFT JOIN assessment_marks am ON am.assessment_id = a.id
       WHERE ${conditions.join(' AND ')}
       GROUP BY g.id, g.name, g.level, a.term, a.subject
       ORDER BY g.level ASC, a.term ASC, a.subject ASC`,
            params
        );

        const summary = {
            filters: {
                academicYearId: query.academicYearId ?? null,
                gradeId: query.gradeId ?? null,
                term: query.term ?? null,
            },
            rows: result.rows,
        };

        if (query.format === 'csv') {
            const csv = toCsv(
                ['gradeName', 'term', 'subject', 'marksCount', 'averageMarks', 'averagePercentage'],
                result.rows.map((r) => ({ ...r }))
            );
            return { format: 'csv', csv, summary };
        }

        return { format: 'json', summary };
    });
}