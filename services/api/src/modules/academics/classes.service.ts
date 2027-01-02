import type { Request } from 'express';
import { z } from 'zod';
import { withRequestTenant } from '../../middleware/tenant-context';
import { createHttpError } from '../../utils/http';

export const createClassStreamSchema = z.object({
  academicYearId: z.string().uuid(),
  gradeId: z.string().uuid(),
  section: z.string().trim().min(1).max(20),
  room: z.string().trim().max(50).optional(),
  classTeacherId: z.string().uuid().optional(),
});

export type CreateClassStreamInput = z.infer<typeof createClassStreamSchema>;

export async function listDivisions(req: Request) {
  return withRequestTenant(req, async (client) => {
    const result = await client.query(
      `SELECT d.id, d.name,
              COUNT(DISTINCT g.id)::int AS "gradeCount",
              COUNT(DISTINCT cs.id)::int AS "classCount"
       FROM divisions d
       LEFT JOIN grades g ON g.division_id = d.id
       LEFT JOIN class_streams cs ON cs.grade_id = g.id
       GROUP BY d.id
       ORDER BY d.name ASC`
    );
    return result.rows;
  });
}

export async function listGrades(req: Request, divisionId?: string) {
  return withRequestTenant(req, async (client) => {
    const params: unknown[] = [];
    const whereClause = divisionId ? 'WHERE g.division_id = $1' : '';
    if (divisionId) params.push(divisionId);

    const result = await client.query(
      `SELECT g.id, g.level, g.name, d.name AS "divisionName"
       FROM grades g
       JOIN divisions d ON d.id = g.division_id
       ${whereClause}
       ORDER BY g.level ASC`,
      params
    );
    return result.rows;
  });
}

export async function listClassStreams(req: Request, gradeId?: string) {
  return withRequestTenant(req, async (client) => {
    const params: unknown[] = [];
    const whereClause = gradeId ? 'WHERE cs.grade_id = $1' : '';
    if (gradeId) params.push(gradeId);

    const result = await client.query(
      `SELECT cs.id, cs.section, cs.room, cs.status,
              g.id AS "gradeId", g.name AS "gradeName",
              ay.year_label AS "academicYear",
              s.id AS "classTeacherId", s.name AS "classTeacherName",
              COUNT(st.id)::int AS "studentCount"
       FROM class_streams cs
       JOIN grades g ON g.id = cs.grade_id
       JOIN academic_years ay ON ay.id = cs.academic_year_id
       LEFT JOIN staff s ON s.id = cs.class_teacher_id
       LEFT JOIN students st ON st.class_stream_id = cs.id AND st.status = 'ACTIVE'
       ${whereClause}
       GROUP BY cs.id, g.id, ay.year_label, s.id
       ORDER BY g.level ASC, cs.section ASC`,
      params
    );
    return result.rows;
  });
}

export async function createClassStream(req: Request, input: CreateClassStreamInput) {
  return withRequestTenant(req, async (client) => {
    const existing = await client.query(
      `SELECT id FROM class_streams
       WHERE academic_year_id = $1 AND grade_id = $2 AND section = $3`,
      [input.academicYearId, input.gradeId, input.section]
    );
    if (existing.rows.length > 0) {
      throw createHttpError(409, 'CLASS_EXISTS', 'This class stream already exists');
    }

    const inserted = await client.query(
      `INSERT INTO class_streams (academic_year_id, grade_id, section, room, class_teacher_id)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, academic_year_id AS "academicYearId", grade_id AS "gradeId",
                 section, room, class_teacher_id AS "classTeacherId", status`,
      [
        input.academicYearId,
        input.gradeId,
        input.section,
        input.room ?? null,
        input.classTeacherId ?? null,
      ]
    );
    return inserted.rows[0];
  });
}
