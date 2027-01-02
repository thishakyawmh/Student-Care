import type { Request } from 'express';
import { withRequestTenant } from '../../middleware/tenant-context';
import { createHttpError } from '../../utils/http';
import type {
    DailyRegisterQuery,
    MonthlyCalendarQuery,
    StreamMetricsQuery,
    StudentHistoryQuery,
} from './attendance.schema';

function resolveDate(dateInput?: string): string {
    if (dateInput) {
        return dateInput;
    }
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Colombo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date());
}

/**
 * Daily attendance register: students joined with their attendance row
 * for the given date (defaults to today).
 */
export async function getDailyRegister(req: Request, query: DailyRegisterQuery) {
    return withRequestTenant(req, async (client) => {
        const date = resolveDate(query.date);
        const conditions: string[] = ['st.status = \'ACTIVE\''];
        const params: unknown[] = [date];

        if (query.classStreamId) {
            params.push(query.classStreamId);
            conditions.push(`st.class_stream_id = $${params.length}`);
        }
        if (query.gradeId) {
            params.push(query.gradeId);
            conditions.push(`cs.grade_id = $${params.length}`);
        }
        if (query.status) {
            params.push(query.status);
            conditions.push(`COALESCE(da.status::text, 'ABSENT') = $${params.length}`);
        }
        if (query.search) {
            params.push(`%${query.search}%`);
            const idx = params.length;
            conditions.push(`(st.name ILIKE $${idx} OR st.admission_no ILIKE $${idx})`);
        }

        const whereClause = `WHERE ${conditions.join(' AND ')}`;
        const offset = (query.page - 1) * query.limit;
        params.push(query.limit, offset);
        const limitIdx = params.length - 1;
        const offsetIdx = params.length;

        const result = await client.query(
            `SELECT st.id AS "studentId", st.admission_no AS "admissionNo", st.name AS "studentName",
              st.roll_no AS "rollNo",
              st.class_stream_id AS "classStreamId",
              cs.section, g.name AS "gradeName",
              COALESCE(da.attendance_date, $1::date)::text AS "attendanceDate",
              COALESCE(da.status::text, 'ABSENT') AS "status",
              COALESCE(da.source::text, 'AUTO_ABSENT') AS "source",
              da.first_in_at AS "firstInAt",
              da.last_out_at AS "lastOutAt",
              da.total_minutes_present AS "totalMinutesPresent",
              da.late_minutes AS "lateMinutes",
              da.is_auto_absent AS "isAutoAbsent",
              da.remarks,
              da.id AS "attendanceId"
       FROM students st
       LEFT JOIN class_streams cs ON cs.id = st.class_stream_id
       LEFT JOIN grades g ON g.id = cs.grade_id
       LEFT JOIN daily_attendance da
         ON da.student_id = st.id AND da.attendance_date = $1::date
       ${whereClause}
       ORDER BY g.level ASC NULLS LAST, cs.section ASC NULLS LAST, st.roll_no ASC NULLS LAST, st.name ASC
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
            params
        );

        return { date, records: result.rows };
    });
}

/**
 * Stream ring metrics: per-class attendance counts and percentages for
 * the given date.
 */
export async function getStreamMetrics(req: Request, query: StreamMetricsQuery) {
    return withRequestTenant(req, async (client) => {
        const date = resolveDate(query.date);

        const result = await client.query(
            `SELECT cs.id AS "classStreamId",
              g.name AS "gradeName",
              cs.section,
              COALESCE(st_teacher.name, 'Class Teacher') AS "classTeacher",
              COUNT(st.id)::int AS "totalStudents",
              COUNT(*) FILTER (WHERE da.status = 'PRESENT')::int AS "presentCount",
              COUNT(*) FILTER (WHERE da.status = 'ABSENT' OR da.status IS NULL)::int AS "absentCount",
              COUNT(*) FILTER (WHERE da.status = 'LATE')::int AS "lateCount",
              COUNT(*) FILTER (WHERE da.status = 'EXCUSED')::int AS "excusedCount",
              COUNT(*) FILTER (WHERE da.status = 'HALF_DAY')::int AS "halfDayCount",
              CASE WHEN COUNT(st.id) = 0 THEN 0
                   ELSE ROUND(
                     (COUNT(*) FILTER (WHERE da.status IN ('PRESENT', 'LATE')))::numeric
                     / COUNT(st.id)::numeric * 100, 1
                   )::float
              END AS "attendanceRate"
       FROM class_streams cs
       JOIN grades g ON g.id = cs.grade_id
       LEFT JOIN staff st_teacher ON st_teacher.id = cs.class_teacher_id
       LEFT JOIN students st ON st.class_stream_id = cs.id AND st.status = 'ACTIVE'
       LEFT JOIN daily_attendance da
         ON da.student_id = st.id AND da.attendance_date = $1::date
       GROUP BY cs.id, g.name, g.level, cs.section, st_teacher.name
       HAVING COUNT(st.id) > 0
       ORDER BY g.level ASC, cs.section ASC`,
            [date]
        );

        return { date, streams: result.rows };
    });
}

/**
 * Student attendance history within a date range.
 */
export async function getStudentHistory(
    req: Request,
    studentId: string,
    query: StudentHistoryQuery
) {
    return withRequestTenant(req, async (client) => {
        const conditions: string[] = ['student_id = $1'];
        const params: unknown[] = [studentId];

        if (query.from) {
            params.push(query.from);
            conditions.push(`attendance_date >= $${params.length}`);
        }
        if (query.to) {
            params.push(query.to);
            conditions.push(`attendance_date <= $${params.length}`);
        }

        const offset = (query.page - 1) * query.limit;
        params.push(query.limit, offset);
        const limitIdx = params.length - 1;
        const offsetIdx = params.length;

        const result = await client.query(
            `SELECT id, attendance_date AS "attendanceDate", status, source,
              first_in_at AS "firstInAt", last_out_at AS "lastOutAt",
              total_minutes_present AS "totalMinutesPresent",
              late_minutes AS "lateMinutes", is_auto_absent AS "isAutoAbsent",
              remarks
       FROM daily_attendance
       WHERE ${conditions.join(' AND ')}
       ORDER BY attendance_date DESC
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
            params
        );

        return result.rows;
    });
}

/**
 * Monthly attendance calendar for a student (parent mobile view).
 */
export async function getMonthlyCalendar(
    req: Request,
    studentId: string,
    query: MonthlyCalendarQuery
) {
    return withRequestTenant(req, async (client) => {
        const month = query.month ?? new Date().toISOString().slice(0, 7);
        const [yearStr, monthStr] = month.split('-');
        const year = Number(yearStr);
        const m = Number(monthStr);
        const monthStart = `${month}-01`;
        const nextMonth = m === 12 ? `${year + 1}-01-01` : `${year}-${String(m + 1).padStart(2, '0')}-01`;

        const studentCheck = await client.query('SELECT id FROM students WHERE id = $1', [studentId]);
        if (studentCheck.rows.length === 0) {
            throw createHttpError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
        }

        const result = await client.query(
            `SELECT attendance_date AS "attendanceDate", status,
              first_in_at AS "firstInAt", last_out_at AS "lastOutAt"
       FROM daily_attendance
       WHERE student_id = $1
         AND attendance_date >= $2
         AND attendance_date < $3
       ORDER BY attendance_date ASC`,
            [studentId, monthStart, nextMonth]
        );

        return { studentId, month, days: result.rows };
    });
}