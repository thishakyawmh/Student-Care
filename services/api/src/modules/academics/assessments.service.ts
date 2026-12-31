import type { Request } from 'express';
import { z } from 'zod';
import { withRequestTenant } from '../../middleware/tenant-context';
import { createHttpError } from '../../utils/http';

export const ASSESSMENT_TERMS = ['Term 1', 'Term 2', 'Term 3'] as const;
export const GRADE_LETTERS = ['A', 'B', 'C', 'S', 'F'] as const;

export const createAssessmentSchema = z.object({
  academicYearId: z.string().uuid(),
  gradeId: z.string().uuid(),
  classStreamId: z.string().uuid().optional(),
  title: z.string().trim().min(2).max(150),
  term: z.enum(ASSESSMENT_TERMS),
  subject: z.string().trim().min(2).max(100).optional().default('All Subjects'),
  maxMarks: z.number().positive().max(1000).optional().default(100),
});

export const upsertMarksSchema = z.object({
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

export type CreateAssessmentInput = z.infer<typeof createAssessmentSchema>;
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
              ay.year_label AS "academicYear",
              COALESCE(AVG(am.marks), 0)::float AS "averageScore",
              COUNT(am.id)::int AS "markedCount"
       FROM assessments a
       JOIN grades g ON g.id = a.grade_id
       JOIN academic_years ay ON ay.id = a.academic_year_id
       LEFT JOIN assessment_marks am ON am.assessment_id = a.id
       ${whereClause}
       GROUP BY a.id, g.id, ay.year_label
       ORDER BY a.created_at DESC`,
      params
    );

    return result.rows;
  });
}

export async function createAssessment(req: Request, input: CreateAssessmentInput) {
  return withRequestTenant(req, async (client) => {
    const classesRes = await client.query<{ id: string }>(
      `SELECT id FROM class_streams
       WHERE grade_id = $1 AND academic_year_id = $2 AND status = 'ACTIVE'`,
      [input.gradeId, input.academicYearId]
    );

    const targetClassIds =
      classesRes.rows.length > 0 ? classesRes.rows.map((r) => r.id) : [null];

    const created = [];
    for (const classStreamId of targetClassIds) {
      const inserted = await client.query(
        `INSERT INTO assessments (academic_year_id, grade_id, class_stream_id, title, term, subject, max_marks, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, academic_year_id AS "academicYearId", grade_id AS "gradeId",
                   class_stream_id AS "classStreamId",
                   title, term, subject, max_marks::float AS "maxMarks",
                   published, created_at AS "createdAt"`,
        [
          input.academicYearId,
          input.gradeId,
          classStreamId,
          input.title,
          input.term,
          input.subject,
          input.maxMarks,
          req.auth?.sub ?? null,
        ]
      );
      created.push(inserted.rows[0]);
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
