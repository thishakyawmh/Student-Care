import type { Request } from 'express';
import { withRequestTenant } from '../../middleware/tenant-context';
import { createHttpError } from '../../utils/http';
import type {
  CreateStaffInput,
  ListStaffQuery,
  UpdateStaffInput,
  UpdateStaffRoleInput,
} from './staff.schema';

export async function listStaff(req: Request, query: ListStaffQuery) {
  return withRequestTenant(req, async (client) => {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (query.search) {
      params.push(`%${query.search}%`);
      const idx = params.length;
      conditions.push(`(s.name ILIKE $${idx} OR s.email ILIKE $${idx} OR s.designation ILIKE $${idx})`);
    }

    if (query.role) {
      params.push(query.role);
      conditions.push(`s.role = $${params.length}`);
    }

    if (query.status) {
      params.push(query.status);
      conditions.push(`s.status = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await client.query(
      `SELECT s.id, s.name, s.email, s.phone, s.designation, s.role, s.status,
              s.created_at AS "createdAt", s.updated_at AS "updatedAt",
              COALESCE(
                ARRAY_AGG(ss.subject_name ORDER BY ss.subject_name)
                FILTER (WHERE ss.subject_name IS NOT NULL),
                '{}'
              ) AS subjects
       FROM staff s
       LEFT JOIN staff_subjects ss ON ss.staff_id = s.id
       ${whereClause}
       GROUP BY s.id
       ORDER BY s.name ASC`,
      params
    );

    return result.rows;
  });
}

export async function createStaff(req: Request, input: CreateStaffInput) {
  return withRequestTenant(req, async (client) => {
    const existing = await client.query('SELECT id FROM staff WHERE email = $1', [input.email]);
    if (existing.rows.length > 0) {
      throw createHttpError(409, 'STAFF_EXISTS', 'A staff member with this email already exists');
    }

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO staff (name, email, phone, designation, role, status)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, name, email, phone, designation, role, status,
                 created_at AS "createdAt", updated_at AS "updatedAt"`,
      [
        input.name,
        input.email,
        input.phone ?? null,
        input.designation ?? null,
        input.role,
        input.status,
      ]
    );

    const staff = inserted.rows[0];

    for (const subject of input.subjects) {
      await client.query(
        `INSERT INTO staff_subjects (staff_id, subject_name)
         VALUES ($1, $2)
         ON CONFLICT (staff_id, subject_name) DO NOTHING`,
        [staff.id, subject]
      );
    }

    return { ...staff, subjects: input.subjects };
  });
}

export async function updateStaff(req: Request, staffId: string, input: UpdateStaffInput) {
  return withRequestTenant(req, async (client) => {
    const updated = await client.query<{ id: string }>(
      `UPDATE staff
       SET name = COALESCE($1, name),
           email = COALESCE($2, email),
           phone = COALESCE($3, phone),
           designation = COALESCE($4, designation),
           status = COALESCE($5, status),
           updated_at = NOW()
       WHERE id = $6
       RETURNING id, name, email, phone, designation, role, status,
                 created_at AS "createdAt", updated_at AS "updatedAt"`,
      [
        input.name ?? null,
        input.email ?? null,
        input.phone ?? null,
        input.designation ?? null,
        input.status ?? null,
        staffId,
      ]
    );

    if (updated.rows.length === 0) {
      throw createHttpError(404, 'STAFF_NOT_FOUND', 'Staff member not found');
    }

    if (input.subjects !== undefined) {
      await client.query('DELETE FROM staff_subjects WHERE staff_id = $1', [staffId]);
      for (const subject of input.subjects) {
        await client.query(
          `INSERT INTO staff_subjects (staff_id, subject_name)
           VALUES ($1, $2)
           ON CONFLICT (staff_id, subject_name) DO NOTHING`,
          [staffId, subject]
        );
      }
    }

    const subjectsRes = await client.query<{ subject_name: string }>(
      'SELECT subject_name FROM staff_subjects WHERE staff_id = $1 ORDER BY subject_name',
      [staffId]
    );

    return {
      ...updated.rows[0],
      subjects: subjectsRes.rows.map((r) => r.subject_name),
    };
  });
}

export async function deleteStaff(req: Request, staffId: string) {
  return withRequestTenant(req, async (client) => {
    const deleted = await client.query(
      'DELETE FROM staff WHERE id = $1 RETURNING id',
      [staffId]
    );

    if (deleted.rows.length === 0) {
      throw createHttpError(404, 'STAFF_NOT_FOUND', 'Staff member not found');
    }

    return { id: staffId, deleted: true };
  });
}

export async function updateStaffRole(
  req: Request,
  staffId: string,
  input: UpdateStaffRoleInput
) {
  if (req.auth?.sub === staffId) {
    throw createHttpError(
      403,
      'SELF_ROLE_MODIFICATION_FORBIDDEN',
      'Staff members cannot modify their own role'
    );
  }

  return withRequestTenant(req, async (client) => {
    const updated = await client.query(
      `UPDATE staff
       SET role = $1, updated_at = NOW()
       WHERE id = $2
       RETURNING id, name, email, phone, designation, role, status,
                 created_at AS "createdAt", updated_at AS "updatedAt"`,
      [input.role, staffId]
    );

    if (updated.rows.length === 0) {
      throw createHttpError(404, 'STAFF_NOT_FOUND', 'Staff member not found');
    }

    return updated.rows[0];
  });
}
