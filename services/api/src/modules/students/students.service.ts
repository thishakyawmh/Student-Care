import type { Request } from 'express';
import { withRequestTenant } from '../../middleware/tenant-context';
import { createHttpError } from '../../utils/http';
import { encryptNic, hashNic } from './nic-crypto.util';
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

    const todayColombo = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Colombo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    params.push(todayColombo);
    const todayIdx = params.length;

    params.push(query.limit, offset);
    const limitIdx = params.length - 1;
    const offsetIdx = params.length;

    const result = await client.query(
      `SELECT st.id, st.admission_no AS "admissionNo", st.name, st.gender,
              st.dob, st.roll_no AS "rollNo", st.address, st.status,
              st.admission_date AS "admissionDate",
              st.medium_of_instruction AS "mediumOfInstruction",
              st.calling_name AS "callingName",
              st.birth_cert_no AS "birthCertNo",
              st.nationality, st.religion, st.district,
              st.temporary_address AS "temporaryAddress",
              st.class_stream_id AS "classStreamId",
              cs.section, g.name AS "gradeName", g.level AS "gradeLevel",
              pg.name AS "guardianName", pg.phone AS "guardianPhone",
              pg.relation AS "guardianRelation",
              da.status::text AS "todayStatus",
              da.first_in_at AS "firstInAt",
              da.last_out_at AS "lastOutAt",
              st.created_at AS "createdAt"
       FROM students st
       LEFT JOIN class_streams cs ON cs.id = st.class_stream_id
       LEFT JOIN grades g ON g.id = cs.grade_id
       LEFT JOIN daily_attendance da ON da.student_id = st.id AND da.attendance_date = $${todayIdx}::date
       LEFT JOIN LATERAL (
         SELECT gr.name, gr.phone, sg.relation
         FROM student_guardians sg
         JOIN guardians gr ON gr.id = sg.guardian_id
         WHERE sg.student_id = st.id
         ORDER BY sg.is_primary DESC, sg.id ASC
         LIMIT 1
       ) pg ON TRUE
       ${whereClause}
       ORDER BY st.name ASC
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      params
    );

    return result.rows;
  });
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getStudentById(req: Request, studentIdOrAdmissionNo: string) {
  return withRequestTenant(req, async (client) => {
    const isUuid = UUID_REGEX.test(studentIdOrAdmissionNo.trim());
    const todayColombo = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Colombo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    const result = await client.query(
      `SELECT st.id, st.admission_no AS "admissionNo", st.name, st.gender,
              st.dob, st.roll_no AS "rollNo", st.address, st.status,
              st.admission_date AS "admissionDate",
              st.medium_of_instruction AS "mediumOfInstruction",
              st.calling_name AS "callingName",
              st.birth_cert_no AS "birthCertNo",
              st.nationality, st.religion, st.district,
              st.temporary_address AS "temporaryAddress",
              st.class_stream_id AS "classStreamId",
              cs.section, g.name AS "gradeName", g.level AS "gradeLevel",
              pg.name AS "guardianName", pg.phone AS "guardianPhone",
              pg.relation AS "guardianRelation",
              da.status::text AS "todayStatus",
              st.created_at AS "createdAt", st.updated_at AS "updatedAt"
       FROM students st
       LEFT JOIN class_streams cs ON cs.id = st.class_stream_id
       LEFT JOIN grades g ON g.id = cs.grade_id
       LEFT JOIN daily_attendance da ON da.student_id = st.id AND da.attendance_date = $2::date
       LEFT JOIN LATERAL (
         SELECT gr.name, gr.phone, sg.relation
         FROM student_guardians sg
         JOIN guardians gr ON gr.id = sg.guardian_id
         WHERE sg.student_id = st.id
         ORDER BY sg.is_primary DESC, sg.id ASC
         LIMIT 1
       ) pg ON TRUE
       WHERE ${isUuid ? 'st.id = $1' : 'UPPER(st.admission_no) = UPPER($1)'}`,
      [studentIdOrAdmissionNo.trim(), todayColombo]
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
      `INSERT INTO students (
         admission_no, admission_date, medium_of_instruction,
         name, calling_name, gender, dob, birth_cert_no,
         nationality, religion, class_stream_id, roll_no,
         district, address, temporary_address
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
       RETURNING id, admission_no AS "admissionNo",
                 admission_date AS "admissionDate",
                 medium_of_instruction AS "mediumOfInstruction",
                 name, calling_name AS "callingName", gender, dob,
                 birth_cert_no AS "birthCertNo", nationality, religion,
                 class_stream_id AS "classStreamId", roll_no AS "rollNo",
                 district, address, temporary_address AS "temporaryAddress",
                 status, created_at AS "createdAt"`,
      [
        input.admissionNo,
        input.admissionDate ?? null,
        input.mediumOfInstruction ?? null,
        input.name,
        input.callingName ?? null,
        input.gender ?? null,
        input.dob ?? null,
        input.birthCertNo ?? null,
        input.nationality ?? null,
        input.religion ?? null,
        input.classStreamId ?? null,
        input.rollNo ?? null,
        input.district ?? null,
        input.address ?? null,
        input.temporaryAddress ?? null,
      ]
    );

    const createdStudent = inserted.rows[0];

    if (input.guardianName && input.guardianPhone) {
      const nicHash = input.guardianNic ? hashNic(input.guardianNic) : null;
      const nicEncrypted = input.guardianNic ? encryptNic(input.guardianNic) : null;
      const guardianRes = await client.query<{ id: string }>(
        `INSERT INTO guardians (name, phone, nic_encrypted, nic_hash, address)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (nic_hash) DO UPDATE
           SET name = EXCLUDED.name,
               phone = EXCLUDED.phone
         RETURNING id`,
        [
          input.guardianName,
          input.guardianPhone,
          nicEncrypted,
          nicHash,
          input.address ?? null,
        ]
      );
      const guardianId = guardianRes.rows[0]?.id;
      if (guardianId) {
        await client.query(
          `INSERT INTO student_guardians (student_id, guardian_id, relation, is_primary)
           VALUES ($1, $2, $3, TRUE)
           ON CONFLICT (student_id, guardian_id) DO NOTHING`,
          [createdStudent.id, guardianId, input.guardianRelation || 'Guardian']
        );
      }
      return {
        ...createdStudent,
        guardianName: input.guardianName,
        guardianPhone: input.guardianPhone,
        guardianRelation: input.guardianRelation || 'Guardian',
      };
    }

    return createdStudent;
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
