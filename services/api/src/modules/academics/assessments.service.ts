import type { Request } from 'express';
import { z } from 'zod';
import { withRequestTenant } from '../../middleware/tenant-context';
import { createHttpError } from '../../utils/http';

export const ASSESSMENT_TERMS = ['Term 1', 'Term 2', 'Term 3'] as const;
export const GRADE_LETTERS = ['A', 'B', 'C', 'S', 'F'] as const;

export const createAssessmentSchema = z.object({
  academicYearId: z.string().uuid().optional(),
  gradeId: z.string().uuid().optional(),
  gradeLevel: z.coerce.number().int().min(1).max(13).optional(),
  classStreamId: z.string().uuid().optional(),
  title: z.string().trim().min(2).max(150),
  term: z.enum(ASSESSMENT_TERMS),
  subject: z.string().trim().min(2).max(100).optional().default('All Subjects'),
  maxMarks: z.number().positive().max(1000).optional().default(100),
});

export const upsertMarksSchema = z.object({
  subject: z.string().trim().min(1).max(100).optional().default('General'),
  entries: z
    .array(
      z.object({
        studentId: z.string().uuid(),
        marks: z.number().min(0).max(1000),
        gradeLetter: z.enum(GRADE_LETTERS).optional(),
        remarks: z.string().trim().max(300).optional(),
      })
    )
    .min(1),
});

export const updateAssessmentSchema = z.object({
  title: z.string().trim().min(2).max(150).optional(),
  term: z.enum(ASSESSMENT_TERMS).optional(),
  subject: z.string().trim().min(2).max(100).optional(),
  maxMarks: z.number().positive().max(1000).optional(),
});

export type CreateAssessmentInput = z.infer<typeof createAssessmentSchema>;
export type UpdateAssessmentInput = z.infer<typeof updateAssessmentSchema>;
export type UpsertMarksInput = z.infer<typeof upsertMarksSchema>;

function computeGradeLetter(marks: number, maxMarks: number): (typeof GRADE_LETTERS)[number] {
  const pct = maxMarks > 0 ? (marks / maxMarks) * 100 : 0;
  if (pct >= 75) return 'A';
  if (pct >= 65) return 'B';
  if (pct >= 55) return 'C';
  if (pct >= 35) return 'S';
  return 'F';
}

export async function listAssessments(req: Request, term?: string) {
  return withRequestTenant(req, async (client) => {
    const params: unknown[] = [];
    const whereClause = term ? 'WHERE a.term = $1' : '';
    if (term) params.push(term);

    const result = await client.query(
      `SELECT a.id, a.title, a.term, a.subject,
              a.max_marks::float AS "maxMarks",
              a.published, a.published_at AS "publishedAt",
              g.id AS "gradeId", g.name AS "gradeName",
              cs.id AS "classStreamId", cs.section AS "classSection",
              ay.year_label AS "academicYear",
              ROUND(COALESCE(AVG(am.marks), 0)::numeric, 2)::float AS "averageScore",
              COUNT(DISTINCT am.student_id)::int AS "markedCount",
              COALESCE(
                LEAST(
                  100,
                  ROUND(
                    COUNT(DISTINCT am.student_id)::numeric * 100.0 /
                    NULLIF((
                      SELECT COUNT(*)::int
                      FROM students s
                      LEFT JOIN class_streams scs ON scs.id = s.class_stream_id
                      WHERE s.status = 'ACTIVE'
                        AND (
                          (a.class_stream_id IS NOT NULL AND s.class_stream_id = a.class_stream_id)
                          OR (a.class_stream_id IS NULL AND scs.grade_id = a.grade_id)
                        )
                    ), 0)
                  )
                )::int,
                0
              ) AS "submissionProgress"
       FROM assessments a
       JOIN grades g ON g.id = a.grade_id
       JOIN academic_years ay ON ay.id = a.academic_year_id
       LEFT JOIN class_streams cs ON cs.id = a.class_stream_id
       LEFT JOIN assessment_marks am ON am.assessment_id = a.id
       ${whereClause}
       GROUP BY a.id, g.id, cs.id, ay.year_label
       ORDER BY a.created_at DESC, cs.section ASC`,
      params
    );

    return result.rows;
  });
}

export async function createAssessment(req: Request, input: CreateAssessmentInput) {
  return withRequestTenant(req, async (client) => {
    let academicYearId = input.academicYearId;
    if (!academicYearId) {
      const yr = await client.query<{ id: string }>(
        'SELECT id FROM academic_years WHERE is_current = TRUE LIMIT 1'
      );
      if (yr.rows.length === 0) {
        throw createHttpError(400, 'NO_ACADEMIC_YEAR', 'No active academic year found');
      }
      academicYearId = yr.rows[0].id;
    }

    let gradeId = input.gradeId;
    let gradeName: string | null = null;
    if (!gradeId) {
      const gr = input.gradeLevel
        ? await client.query<{ id: string; name: string }>(
          'SELECT id, name FROM grades WHERE level = $1 LIMIT 1',
          [input.gradeLevel]
        )
        : await client.query<{ id: string; name: string }>(
          'SELECT id, name FROM grades ORDER BY level ASC LIMIT 1'
        );
      if (gr.rows.length === 0) {
        throw createHttpError(400, 'NO_GRADE_FOUND', 'Target grade not found');
      }
      gradeId = gr.rows[0].id;
      gradeName = gr.rows[0].name;
    } else {
      const gr = await client.query<{ name: string }>(
        'SELECT name FROM grades WHERE id = $1 LIMIT 1',
        [gradeId]
      );
      gradeName = gr.rows[0]?.name ?? null;
    }

    let createdByStaffId: string | null = null;
    if (req.auth?.sub) {
      const staffRes = await client.query<{ id: string }>(
        'SELECT id FROM staff WHERE control_user_id = $1 OR id = $1 LIMIT 1',
        [req.auth.sub]
      );
      createdByStaffId = staffRes.rows[0]?.id ?? null;
    }

    const classesRes = await client.query<{ id: string; section: string }>(
      `SELECT id, section FROM class_streams
       WHERE grade_id = $1 AND status = 'ACTIVE'
       ORDER BY section ASC`,
      [gradeId]
    );

    const targetClasses =
      classesRes.rows.length > 0 ? classesRes.rows : [{ id: null, section: null }];

    const created = [];
    for (const cls of targetClasses) {
      const inserted = await client.query(
        `INSERT INTO assessments (academic_year_id, grade_id, class_stream_id, title, term, subject, max_marks, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, academic_year_id AS "academicYearId", grade_id AS "gradeId",
                   class_stream_id AS "classStreamId",
                   title, term, subject, max_marks::float AS "maxMarks",
                   published, created_at AS "createdAt"`,
        [
          academicYearId,
          gradeId,
          cls.id,
          input.title,
          input.term,
          input.subject,
          input.maxMarks,
          createdByStaffId,
        ]
      );
      created.push({
        ...inserted.rows[0],
        gradeName,
        classSection: cls.section,
        submissionProgress: 0,
        averageScore: 0,
      });
    }

    return created.length === 1 ? created[0] : created;
  });
}

export async function upsertAssessmentMarks(
  req: Request,
  assessmentId: string,
  input: UpsertMarksInput
) {
  return withRequestTenant(req, async (client) => {
    const assessmentRes = await client.query<{ id: string; max_marks: string }>(
      'SELECT id, max_marks FROM assessments WHERE id = $1',
      [assessmentId]
    );
    if (assessmentRes.rows.length === 0) {
      throw createHttpError(404, 'ASSESSMENT_NOT_FOUND', 'Assessment not found');
    }

    const maxMarks = Number(assessmentRes.rows[0].max_marks);
    if (input.subject && input.subject !== 'General' && input.subject !== 'All Subjects') {
      await client.query(
        'UPDATE assessments SET subject = $1, updated_at = NOW() WHERE id = $2',
        [input.subject, assessmentId]
      );
    }
    const saved = [];

    for (const entry of input.entries) {
      if (entry.marks > maxMarks) {
        throw createHttpError(
          400,
          'INVALID_MARKS',
          `Marks (${entry.marks}) cannot exceed maxMarks (${maxMarks})`
        );
      }

      const letter = entry.gradeLetter ?? computeGradeLetter(entry.marks, maxMarks);
      const res = await client.query(
        `INSERT INTO assessment_marks (assessment_id, student_id, marks, grade_letter, remarks)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (assessment_id, student_id)
         DO UPDATE SET marks = EXCLUDED.marks,
                       grade_letter = EXCLUDED.grade_letter,
                       remarks = EXCLUDED.remarks,
                       updated_at = NOW()
         RETURNING id, assessment_id AS "assessmentId", student_id AS "studentId",
                   marks::float AS marks, grade_letter AS "gradeLetter", remarks`,
        [assessmentId, entry.studentId, entry.marks, letter, entry.remarks ?? null]
      );
      saved.push(res.rows[0]);
    }

    return saved;
  });
}

export async function updateAssessment(
  req: Request,
  assessmentId: string,
  input: UpdateAssessmentInput
) {
  return withRequestTenant(req, async (client) => {
    const sets: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (input.title !== undefined) {
      sets.push(`title = $${idx++}`);
      params.push(input.title);
    }
    if (input.term !== undefined) {
      sets.push(`term = $${idx++}`);
      params.push(input.term);
    }
    if (input.subject !== undefined) {
      sets.push(`subject = $${idx++}`);
      params.push(input.subject);
    }
    if (input.maxMarks !== undefined) {
      sets.push(`max_marks = $${idx++}`);
      params.push(input.maxMarks);
    }

    if (sets.length === 0) {
      throw createHttpError(400, 'NO_UPDATES', 'No fields provided to update');
    }

    params.push(assessmentId);
    const result = await client.query(
      `UPDATE assessments
       SET ${sets.join(', ')}, updated_at = NOW()
       WHERE id = $${idx}
       RETURNING id, title, term, subject, max_marks::float AS "maxMarks", published`,
      params
    );

    if (result.rows.length === 0) {
      throw createHttpError(404, 'ASSESSMENT_NOT_FOUND', 'Assessment not found');
    }

    return result.rows[0];
  });
}

export async function deleteAssessment(req: Request, assessmentId: string) {
  return withRequestTenant(req, async (client) => {
    await client.query('DELETE FROM assessment_marks WHERE assessment_id = $1', [assessmentId]);
    const result = await client.query(
      'DELETE FROM assessments WHERE id = $1 RETURNING id, title',
      [assessmentId]
    );

    if (result.rows.length === 0) {
      throw createHttpError(404, 'ASSESSMENT_NOT_FOUND', 'Assessment not found');
    }

    return result.rows[0];
  });
}

export async function getAssessmentSubjects(req: Request, assessmentId: string) {
  return withRequestTenant(req, async (client) => {
    const result = await client.query<{ subject: string }>(
      `SELECT DISTINCT a.subject
       FROM assessments a
       JOIN assessment_marks am ON am.assessment_id = a.id
       WHERE a.id = $1
       ORDER BY a.subject ASC`,
      [assessmentId]
    );
    return result.rows.map((r) => r.subject);
  });
}

export async function getAssessmentMarksBySubject(
  req: Request,
  assessmentId: string,
  subject: string
) {
  return withRequestTenant(req, async (client) => {
    const result = await client.query(
      `SELECT am.student_id AS "studentId",
              s.name AS "studentName",
              s.admission_no AS "admissionNo",
              am.marks::float AS marks,
              am.grade_letter AS "gradeLetter",
              am.remarks
       FROM assessment_marks am
       JOIN assessments a ON a.id = am.assessment_id
       JOIN students s ON s.id = am.student_id
       WHERE am.assessment_id = $1
         AND a.subject = $2
         AND (a.class_stream_id IS NULL OR s.class_stream_id = a.class_stream_id)
       ORDER BY s.name ASC`,
      [assessmentId, subject]
    );
    return result.rows;
  });
}

export async function getClassStreamMarks(
  req: Request,
  classStreamId: string,
  term: string = 'Term 1'
) {
  return withRequestTenant(req, async (client) => {
    const result = await client.query(
      `SELECT am.student_id AS "studentId",
              a.subject,
              am.marks::float AS marks,
              a.max_marks::float AS "maxMarks",
              am.grade_letter AS "gradeLetter"
       FROM assessment_marks am
       JOIN assessments a ON a.id = am.assessment_id
       JOIN students s ON s.id = am.student_id
       WHERE s.class_stream_id = $1
         AND a.term = $2
       ORDER BY s.roll_no ASC, a.subject ASC`,
      [classStreamId, term]
    );
    return result.rows;
  });
}
