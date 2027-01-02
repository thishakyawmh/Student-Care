import type { Request } from 'express';
import { dbManager } from '../../database/connection-manager';
import { withRequestTenant } from '../../middleware/tenant-context';
import { createHttpError } from '../../utils/http';
import { encryptNic, hashNic } from './nic-crypto.util';
import type {
  BulkPromoteInput,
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
              st.class_stream_id AS "classStreamId",
              cs.section, g.name AS "gradeName", g.level AS "gradeLevel",
              pg.name AS "guardianName", pg.phone AS "guardianPhone",
              pg.relation AS "guardianRelation",
              da.status::text AS "todayStatus",
              da.first_in_at AS "firstInAt",
              da.last_out_at AS "lastOutAt",
              COALESCE(att.attendance_rate, 0)::int AS "attendanceRate",
              st.created_at AS "createdAt"
       FROM students st
       LEFT JOIN class_streams cs ON cs.id = st.class_stream_id
       LEFT JOIN grades g ON g.id = cs.grade_id
       LEFT JOIN daily_attendance da ON da.student_id = st.id AND da.attendance_date = $${todayIdx}::date
       LEFT JOIN LATERAL (
         SELECT ROUND(
           COUNT(*) FILTER (WHERE d2.status IN ('PRESENT', 'LATE', 'HALF_DAY'))::numeric * 100.0
           / NULLIF(COUNT(*), 0)
         )::int AS attendance_rate
         FROM daily_attendance d2
         WHERE d2.student_id = st.id
       ) att ON TRUE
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
              st.class_stream_id AS "classStreamId",
              cs.section, g.name AS "gradeName", g.level AS "gradeLevel",
              pg.name AS "guardianName", pg.phone AS "guardianPhone",
              pg.relation AS "guardianRelation",
              pg.address AS "guardianAddress",
              pg.app_linked AS "guardianAppLinked",
              da.status::text AS "todayStatus",
              da.first_in_at AS "firstInAt",
              da.last_out_at AS "lastOutAt",
              COALESCE(att.attendance_rate, 0)::float AS "attendanceRate",
              COALESCE(att.present_days, 0)::int AS "presentDays",
              COALESCE(att.total_days, 0)::int AS "totalAttendanceDays",
              COALESCE(cs_cnt.class_total_students, 0)::int AS "classTotalStudents",
              st.created_at AS "createdAt", st.updated_at AS "updatedAt"
       FROM students st
       LEFT JOIN class_streams cs ON cs.id = st.class_stream_id
       LEFT JOIN grades g ON g.id = cs.grade_id
       LEFT JOIN daily_attendance da ON da.student_id = st.id AND da.attendance_date = $2::date
       LEFT JOIN LATERAL (
         SELECT COUNT(*) FILTER (WHERE d2.status IN ('PRESENT', 'LATE', 'HALF_DAY'))::int AS present_days,
                COUNT(*)::int AS total_days,
                ROUND(
                  COUNT(*) FILTER (WHERE d2.status IN ('PRESENT', 'LATE', 'HALF_DAY'))::numeric * 100.0
                  / NULLIF(COUNT(*), 0),
                  1
                )::float AS attendance_rate
         FROM daily_attendance d2
         WHERE d2.student_id = st.id
       ) att ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS class_total_students
         FROM students s2
         WHERE s2.class_stream_id = st.class_stream_id
           AND s2.status = 'ACTIVE'
       ) cs_cnt ON TRUE
       LEFT JOIN LATERAL (
         SELECT gr.name, gr.phone, gr.address, gr.app_linked, sg.relation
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

export async function deleteStudent(req: Request, studentId: string) {
  const deletedStudent = await withRequestTenant(req, async (client) => {
    const existing = await client.query<{
      id: string;
      admissionNo: string;
      name: string;
    }>(
      `SELECT id, admission_no AS "admissionNo", name
       FROM students
       WHERE id::text = $1 OR UPPER(admission_no) = UPPER($1)
       LIMIT 1`,
      [studentId]
    );

    const target = existing.rows[0];
    if (!target) {
      throw createHttpError(404, 'STUDENT_NOT_FOUND', 'Student not found');
    }

    // Remove dependent rows whose CHECK constraints disallow student_id = NULL
    await client.query(
      `DELETE FROM raw_gate_scans
       WHERE student_id = $1 AND fingerprint_template_id IS NULL`,
      [target.id]
    );
    await client.query(
      `DELETE FROM notices
       WHERE target_type = 'STUDENT' AND target_student_id = $1`,
      [target.id]
    );

    const deleted = await client.query<{
      id: string;
      admissionNo: string;
      name: string;
    }>(
      `DELETE FROM students
       WHERE id = $1
       RETURNING id, admission_no AS "admissionNo", name`,
      [target.id]
    );

    return deleted.rows[0] ?? target;
  });

  if (req.tenant?.schoolId) {
    await dbManager.withControlSchema(async (ctrlClient) => {
      await ctrlClient.query(
        `UPDATE parent_student_associations
         SET is_active = FALSE
         WHERE school_id = $1
           AND school_student_id = $2::uuid
           AND is_active = TRUE`,
        [req.tenant!.schoolId, deletedStudent.id]
      );
    });
  }

  return {
    id: deletedStudent.id,
    admissionNo: deletedStudent.admissionNo,
    name: deletedStudent.name,
    deleted: true,
  };
}

const PROMOTE_ALLOWED_ROLES = new Set(['SCHOOL_ADMIN', 'PRINCIPAL', 'Section Head']);

export async function bulkPromoteStudents(req: Request, input: BulkPromoteInput) {
  const role = req.auth?.role ?? '';
  if (!PROMOTE_ALLOWED_ROLES.has(role)) {
    throw createHttpError(
      403,
      'FORBIDDEN_PROMOTION',
      'Only School Admin, Principal, or Section Head can run bulk promotion'
    );
  }

  return withRequestTenant(req, async (client) => {
    const studentsRes = await client.query<{ id: string; roll_no: string | null }>(
      `SELECT id, roll_no FROM students
       WHERE class_stream_id = $1 AND status = 'ACTIVE'`,
      [input.sourceClassStreamId]
    );

    const excluded = new Set(input.excludeStudentIds);
    let promotedCount = 0;

    for (const student of studentsRes.rows) {
      if (excluded.has(student.id)) continue;

      await client.query(
        `INSERT INTO student_enrollments (student_id, academic_year_id, class_stream_id, roll_no, status)
         VALUES ($1, $2, $3, $4, 'ACTIVE')
         ON CONFLICT (student_id, academic_year_id) DO NOTHING`,
        [student.id, input.targetAcademicYearId, input.targetClassStreamId, student.roll_no]
      );

      await client.query(
        `UPDATE students SET class_stream_id = $1, updated_at = NOW() WHERE id = $2`,
        [input.targetClassStreamId, student.id]
      );
      promotedCount++;
    }

    return {
      promotedCount,
      targetAcademicYearId: input.targetAcademicYearId,
      targetClassStreamId: input.targetClassStreamId,
    };
  });
}
