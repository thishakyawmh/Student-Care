import type { Request } from 'express';
import { z } from 'zod';
import { withRequestTenant } from '../../middleware/tenant-context';
import { createHttpError } from '../../utils/http';
import { encryptNic, hashNic } from './nic-crypto.util';

export const listGuardiansQuerySchema = z.object({
  search: z.string().trim().optional(),
});

export const createGuardianSchema = z.object({
  studentId: z.string().uuid(),
  name: z.string().trim().min(2).max(150),
  phone: z.string().trim().min(5).max(30),
  nic: z.string().trim().min(5).max(20).optional(),
  address: z.string().trim().max(300).optional(),
  relation: z.string().trim().min(2).max(50),
  isPrimary: z.boolean().optional().default(true),
});

export type ListGuardiansQuery = z.infer<typeof listGuardiansQuerySchema>;
export type CreateGuardianInput = z.infer<typeof createGuardianSchema>;

export async function listGuardians(req: Request, query: ListGuardiansQuery) {
  return withRequestTenant(req, async (client) => {
    const params: unknown[] = [];
    let whereClause = '';

    if (query.search) {
      params.push(`%${query.search}%`);
      whereClause = `WHERE g.name ILIKE $1 OR g.phone ILIKE $1 OR st.name ILIKE $1`;
    }

    const result = await client.query(
      `SELECT g.id, g.name, g.phone, g.address, g.app_linked AS "appLinked",
              sg.relation, sg.is_primary AS "isPrimary",
              st.id AS "studentId", st.name AS "studentName",
              st.admission_no AS "admissionNo",
              cs.section, gr.name AS "gradeName"
       FROM guardians g
       LEFT JOIN student_guardians sg ON sg.guardian_id = g.id
       LEFT JOIN students st ON st.id = sg.student_id
       LEFT JOIN class_streams cs ON cs.id = st.class_stream_id
       LEFT JOIN grades gr ON gr.id = cs.grade_id
       ${whereClause}
       ORDER BY g.name ASC`,
      params
    );

    return result.rows;
  });
}

export async function createAndLinkGuardian(req: Request, input: CreateGuardianInput) {
  return withRequestTenant(req, async (client) => {
    const studentCheck = await client.query('SELECT id FROM students WHERE id = $1', [
      input.studentId,
    ]);
    if (studentCheck.rows.length === 0) {
      throw createHttpError(404, 'STUDENT_NOT_FOUND', 'Student not found');
    }

    const nicHash = input.nic ? hashNic(input.nic) : null;
    const nicEncrypted = input.nic ? encryptNic(input.nic) : null;

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO guardians (name, phone, nic_encrypted, nic_hash, address)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, name, phone, address, app_linked AS "appLinked", created_at AS "createdAt"`,
      [input.name, input.phone, nicEncrypted, nicHash, input.address ?? null]
    );

    const guardian = inserted.rows[0];

    await client.query(
      `INSERT INTO student_guardians (student_id, guardian_id, relation, is_primary)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (student_id, guardian_id) DO UPDATE SET relation = EXCLUDED.relation`,
      [input.studentId, guardian.id, input.relation, input.isPrimary]
    );

    return {
      ...guardian,
      studentId: input.studentId,
      relation: input.relation,
      isPrimary: input.isPrimary,
    };
  });
}
