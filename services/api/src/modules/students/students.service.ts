import type { Request } from 'express';
import { withRequestTenant } from '../../middleware/tenant-context';
import { createHttpError } from '../../utils/http';
import type {
  CreateStudentInput,
  EnrolStudentInput,
  ListStudentsQuery,
  UpdateStudentInput,
} from './students.schema';

export async function listStudents(req: Request, query: ListStudentsQuery) {
  return withRequestTenant(req, async (client) => {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (query.search) {
      params.push(`%${query.search}%`);
      const idx = params.length;
      conditions.push(`(st.name ILIKE $${idx} OR st.admission_no ILIKE $${idx})`);
    }

    if (query.gradeId) {
      params.push(query.gradeId);
      conditions.push(`cs.grade_id = $${params.length}`);
    }

    if (query.classStreamId) {
      params.push(query.classStreamId);
      conditions.push(`st.class_stream_id = $${params.length}`);
    }

    if (query.status) {
      params.push(query.status);
      conditions.push(`st.status = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (query.page - 1) * query.limit;

    params.push(query.limit, offset);
    const limitIdx = params.length - 1;
    const offsetIdx = params.length;

    const result = await client.query(
      `SELECT st.id, st.admission_no AS "admissionNo", st.name, st.gender,
              st.dob, st.roll_no AS "rollNo", st.address, st.status,
              st.class_stream_id AS "classStreamId",
              cs.section, g.name AS "gradeName",
              st.created_at AS "createdAt"
       FROM students st
       LEFT JOIN class_streams cs ON cs.id = st.class_stream_id
       LEFT JOIN grades g ON g.id = cs.grade_id
       ${whereClause}
       ORDER BY st.name ASC
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      params
    );

    return result.rows;
  });
}

export async function getStudentById(req: Request, studentId: string) {
  return withRequestTenant(req, async (client) => {
    const result = await client.query(
      `SELECT st.id, st.admission_no AS "admissionNo", st.name, st.gender,
              st.dob, st.roll_no AS "rollNo", st.address, st.status,
              st.class_stream_id AS "classStreamId",
              cs.section, g.name AS "gradeName",
              st.created_at AS "createdAt", st.updated_at AS "updatedAt"
       FROM students st
       LEFT JOIN class_streams cs ON cs.id = st.class_stream_id
       LEFT JOIN grades g ON g.id = cs.grade_id
       WHERE st.id = $1`,
      [studentId]
    );

    if (result.rows.length === 0) {
      throw createHttpError(404, 'STUDENT_NOT_FOUND', 'Student not found');
    }

    return result.rows[0];
  });
}

export async function createStudent(req: Request, input: CreateStudentInput) {
  return withRequestTenant(req, async (client) => {
    const existing = await client.query(
      'SELECT id FROM students WHERE admission_no = $1',
      [input.admissionNo]
    );
    if (existing.rows.length > 0) {
      throw createHttpError(
        409,
        'STUDENT_EXISTS',
        'A student with this admission number already exists'
      );
    }

    const inserted = await client.query(
      `INSERT INTO students (admission_no, name, gender, dob, class_stream_id, roll_no, address)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, admission_no AS "admissionNo", name, gender, dob,
                 class_stream_id AS "classStreamId", roll_no AS "rollNo",
                 address, status, created_at AS "createdAt"`,
      [
        input.admissionNo,
        input.name,
        input.gender ?? null,
        input.dob ?? null,
        input.classStreamId ?? null,
        input.rollNo ?? null,
        input.address ?? null,
      ]
    );

    return inserted.rows[0];
  });
}

export async function updateStudent(
  req: Request,
  studentId: string,
  input: UpdateStudentInput
) {
  return withRequestTenant(req, async (client) => {
    const updated = await client.query(
      `UPDATE students
       SET name = COALESCE($1, name),
           gender = COALESCE($2, gender),
           dob = COALESCE($3, dob),
           class_stream_id = COALESCE($4, class_stream_id),
           roll_no = COALESCE($5, roll_no),
           address = COALESCE($6, address),
           status = COALESCE($7, status),
           updated_at = NOW()
       WHERE id = $8
       RETURNING id, admission_no AS "admissionNo", name, gender, dob,
                 class_stream_id AS "classStreamId", roll_no AS "rollNo",
                 address, status, updated_at AS "updatedAt"`,
      [
        input.name ?? null,
        input.gender ?? null,
        input.dob ?? null,
        input.classStreamId ?? null,
        input.rollNo ?? null,
        input.address ?? null,
        input.status ?? null,
        studentId,
      ]
    );

    if (updated.rows.length === 0) {
      throw createHttpError(404, 'STUDENT_NOT_FOUND', 'Student not found');
    }

    return updated.rows[0];
  });
}

export async function enrolStudent(
  req: Request,
  studentId: string,
  input: EnrolStudentInput
) {
  return withRequestTenant(req, async (client) => {
    const classCheck = await client.query(
      'SELECT id FROM class_streams WHERE id = $1',
      [input.classStreamId]
    );
    if (classCheck.rows.length === 0) {
      throw createHttpError(404, 'CLASS_NOT_FOUND', 'Class stream not found');
    }

    const updated = await client.query(
      `UPDATE students
       SET class_stream_id = $1,
           roll_no = COALESCE($2, roll_no),
           updated_at = NOW()
       WHERE id = $3
       RETURNING id, admission_no AS "admissionNo", name,
                 class_stream_id AS "classStreamId", roll_no AS "rollNo",
                 status, updated_at AS "updatedAt"`,
      [input.classStreamId, input.rollNo ?? null, studentId]
    );

    if (updated.rows.length === 0) {
      throw createHttpError(404, 'STUDENT_NOT_FOUND', 'Student not found');
    }

    return updated.rows[0];
  });
}
