import type { Request } from 'express';
import { withRequestTenant } from '../../middleware/tenant-context';
import { createHttpError } from '../../utils/http';
import type {
    CreateNoticeInput,
    ListNoticesQuery,
    UpdateNoticeInput,
} from './notices.schema';

export async function listNotices(req: Request, query: ListNoticesQuery) {
    return withRequestTenant(req, async (client) => {
        const conditions: string[] = [];
        const params: unknown[] = [];

        if (query.status) {
            params.push(query.status);
            conditions.push(`status = $${params.length}`);
        }
        if (query.priority) {
            params.push(query.priority);
            conditions.push(`priority = $${params.length}`);
        }
        if (query.targetType) {
            params.push(query.targetType);
            conditions.push(`target_type = $${params.length}`);
        }
        if (query.search) {
            params.push(`%${query.search}%`);
            const idx = params.length;
            conditions.push(`(title ILIKE $${idx} OR body ILIKE $${idx})`);
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const offset = (query.page - 1) * query.limit;
        params.push(query.limit, offset);
        const limitIdx = params.length - 1;
        const offsetIdx = params.length;

        const result = await client.query(
            `SELECT id, title, body, priority::text AS priority,
              target_type::text AS "targetType",
              target_grade_id AS "targetGradeId",
              target_class_stream_id AS "targetClassStreamId",
              target_student_id AS "targetStudentId",
              published_by_staff_id AS "publishedByStaffId",
              status::text AS status,
              published_at AS "publishedAt",
              expires_at AS "expiresAt",
              created_at AS "createdAt"
       FROM notices
       ${whereClause}
       ORDER BY
         CASE priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'NORMAL' THEN 2 ELSE 3 END,
         created_at DESC
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
            params
        );

        return result.rows;
    });
}

export async function getNoticeById(req: Request, noticeId: string) {
    return withRequestTenant(req, async (client) => {
        const result = await client.query(
            `SELECT id, title, body, priority::text AS priority,
              target_type::text AS "targetType",
              target_grade_id AS "targetGradeId",
              target_class_stream_id AS "targetClassStreamId",
              target_student_id AS "targetStudentId",
              published_by_staff_id AS "publishedByStaffId",
              status::text AS status,
              published_at AS "publishedAt",
              expires_at AS "expiresAt",
              created_at AS "createdAt", updated_at AS "updatedAt"
       FROM notices
       WHERE id = $1`,
            [noticeId]
        );

        if (result.rows.length === 0) {
            throw createHttpError(404, 'NOTICE_NOT_FOUND', 'Notice not found.');
        }

        return result.rows[0];
    });
}

export async function createNotice(req: Request, input: CreateNoticeInput) {
    return withRequestTenant(req, async (client) => {
        let staffId: string | null = null;
        if (req.auth?.sub) {
            const staffRes = await client.query<{ id: string }>(
                'SELECT id FROM staff WHERE control_user_id = $1 OR id = $1 LIMIT 1',
                [req.auth.sub]
            );
            staffId = staffRes.rows[0]?.id ?? null;
        }
        const publishedAt = input.status === 'PUBLISHED' ? new Date().toISOString() : null;

        const inserted = await client.query(
            `INSERT INTO notices (
         title, body, priority, target_type,
         target_grade_id, target_class_stream_id, target_student_id,
         published_by_staff_id, status, published_at, expires_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id, title, body, priority::text AS priority,
                 target_type::text AS "targetType",
                 status::text AS status,
                 published_at AS "publishedAt",
                 created_at AS "createdAt"`,
            [
                input.title,
                input.body,
                input.priority,
                input.targetType,
                input.targetGradeId ?? null,
                input.targetClassStreamId ?? null,
                input.targetStudentId ?? null,
                staffId,
                input.status,
                publishedAt,
                input.expiresAt ?? null,
            ]
        );

        return inserted.rows[0];
    });
}

export async function updateNotice(
    req: Request,
    noticeId: string,
    input: UpdateNoticeInput
) {
    return withRequestTenant(req, async (client) => {
        const existing = await client.query(
            'SELECT id, status FROM notices WHERE id = $1',
            [noticeId]
        );
        if (existing.rows.length === 0) {
            throw createHttpError(404, 'NOTICE_NOT_FOUND', 'Notice not found.');
        }

        const publishedAt =
            input.status === 'PUBLISHED' && existing.rows[0].status !== 'PUBLISHED'
                ? new Date().toISOString()
                : null;

        const updated = await client.query(
            `UPDATE notices
       SET title = COALESCE($1, title),
           body = COALESCE($2, body),
           priority = COALESCE($3::notice_priority_enum, priority),
           expires_at = COALESCE($4, expires_at),
           status = COALESCE($5::notice_status_enum, status),
           published_at = COALESCE($6, published_at),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $7
       RETURNING id, title, body, priority::text AS priority,
                 status::text AS status, published_at AS "publishedAt",
                 updated_at AS "updatedAt"`,
            [
                input.title ?? null,
                input.body ?? null,
                input.priority ?? null,
                input.expiresAt ?? null,
                input.status ?? null,
                publishedAt,
                noticeId,
            ]
        );

        return updated.rows[0];
    });
}

export async function deleteNotice(req: Request, noticeId: string) {
    return withRequestTenant(req, async (client) => {
        const deleted = await client.query(
            'DELETE FROM notices WHERE id = $1 RETURNING id',
            [noticeId]
        );
        if (deleted.rows.length === 0) {
            throw createHttpError(404, 'NOTICE_NOT_FOUND', 'Notice not found.');
        }
        return { id: noticeId, deleted: true };
    });
}

/**
 * Returns delivery logs for a notice (read/unread tracking).
 */
export async function listNoticeDeliveries(req: Request, noticeId: string) {
    return withRequestTenant(req, async (client) => {
        const noticeCheck = await client.query(
            'SELECT id FROM notices WHERE id = $1',
            [noticeId]
        );
        if (noticeCheck.rows.length === 0) {
            throw createHttpError(404, 'NOTICE_NOT_FOUND', 'Notice not found.');
        }

        const result = await client.query(
            `SELECT id, recipient_type::text AS "recipientType",
              recipient_id AS "recipientId",
              channel::text AS channel,
              delivered_at AS "deliveredAt",
              read_at AS "readAt", is_read AS "isRead",
              delivery_status AS "deliveryStatus"
       FROM notice_deliveries
       WHERE notice_id = $1
       ORDER BY delivered_at DESC`,
            [noticeId]
        );

        return result.rows;
    });
}