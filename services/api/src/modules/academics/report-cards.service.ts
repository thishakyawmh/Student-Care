import type { Request } from 'express';
import { withRequestTenant } from '../../middleware/tenant-context';
import { createHttpError } from '../../utils/http';

export async function publishAssessment(req: Request, assessmentId: string) {
  return withRequestTenant(req, async (client) => {
    const updated = await client.query(
      `UPDATE assessments
       SET published = TRUE, published_at = NOW(), updated_at = NOW()
       WHERE id = $1
       RETURNING id, title, term, subject, published, published_at AS "publishedAt"`,
      [assessmentId]
    );

    if (updated.rows.length === 0) {
      throw createHttpError(404, 'ASSESSMENT_NOT_FOUND', 'Assessment not found');
    }

    return updated.rows[0];
  });
}

export async function getStudentReportCard(
  req: Request,
  studentId: string,
  term?: string
) {
  return withRequestTenant(req, async (client) => {
    const studentRes = await client.query(
      `SELECT st.id, st.admission_no AS "admissionNo", st.name,
              cs.section, g.name AS "gradeName"
       FROM students st
       LEFT JOIN class_streams cs ON cs.id = st.class_stream_id
       LEFT JOIN grades g ON g.id = cs.grade_id
       WHERE st.id = $1`,
      [studentId]
    );

    if (studentRes.rows.length === 0) {
      throw createHttpError(404, 'STUDENT_NOT_FOUND', 'Student not found');
    }

    const params: unknown[] = [studentId];
    const termFilter = term ? 'AND a.term = $2' : '';
    if (term) params.push(term);

    const marksRes = await client.query(
      `SELECT a.id AS "assessmentId", a.title, a.term, a.subject,
              a.max_marks::float AS "maxMarks",
              am.marks::float AS marks,
              am.grade_letter AS "gradeLetter",
              am.remarks,
              (
                SELECT ROUND(AVG(all_am.marks)::numeric, 1)::float
                FROM assessment_marks all_am
                WHERE all_am.assessment_id = a.id
              ) AS "classAvg"
       FROM assessment_marks am
       JOIN assessments a ON a.id = am.assessment_id
       WHERE am.student_id = $1 AND a.published = TRUE ${termFilter}
       ORDER BY a.term ASC, a.subject ASC`,
      params
    );

    return {
      student: studentRes.rows[0],
      results: marksRes.rows,
    };
  });
}
