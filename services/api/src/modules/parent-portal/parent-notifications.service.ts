import type { Request } from 'express';
import { z } from 'zod';
import { dbManager } from '../../database/connection-manager';
import { createHttpError } from '../../utils/http';

export const registerPushTokenSchema = z.object({
  expoPushToken: z.string().trim().min(10).max(255),
  platform: z.enum(['android', 'ios', 'web']).optional(),
  deviceName: z.string().trim().max(120).optional(),
});

export type RegisterPushTokenInput = z.infer<typeof registerPushTokenSchema>;

function requireParentId(req: Request): string {
  const parentId = req.auth?.sub;
  if (!parentId || req.auth?.realm !== 'PARENT') {
    throw createHttpError(401, 'UNAUTHORIZED', 'Parent authentication context is required.');
  }
  return parentId;
}

export async function registerParentPushToken(
  req: Request,
  input: RegisterPushTokenInput
) {
  const parentIdentityId = requireParentId(req);

  return dbManager.withControlSchema(async (client) => {
    const res = await client.query<{ id: string }>(
      `INSERT INTO parent_push_tokens (
         parent_identity_id, expo_push_token, platform, device_name, is_active, last_seen_at
       ) VALUES ($1, $2, $3, $4, TRUE, CURRENT_TIMESTAMP)
       ON CONFLICT (parent_identity_id, expo_push_token)
       DO UPDATE SET
         platform = COALESCE(EXCLUDED.platform, parent_push_tokens.platform),
         device_name = COALESCE(EXCLUDED.device_name, parent_push_tokens.device_name),
         is_active = TRUE,
         last_seen_at = CURRENT_TIMESTAMP
       RETURNING id`,
      [
        parentIdentityId,
        input.expoPushToken,
        input.platform ?? null,
        input.deviceName ?? null,
      ]
    );

    return {
      registered: true,
      tokenId: res.rows[0]?.id,
    };
  });
}

export async function listMyParentNotifications(req: Request, limit = 30) {
  const parentIdentityId = requireParentId(req);
  const clampedLimit = Math.max(1, Math.min(100, limit));

  return dbManager.withControlSchema(async (client) => {
    const res = await client.query<{
      id: string;
      schoolId: string;
      schoolName: string | null;
      studentId: string;
      notificationType: string;
      title: string;
      body: string;
      data: Record<string, unknown>;
      isRead: boolean;
      pushStatus: string;
      createdAt: Date | string;
    }>(
      `SELECT pn.id,
              pn.school_id AS "schoolId",
              s.name AS "schoolName",
              pn.school_student_id AS "studentId",
              pn.notification_type AS "notificationType",
              pn.title,
              pn.body,
              pn.data,
              pn.is_read AS "isRead",
              pn.push_status AS "pushStatus",
              pn.created_at AS "createdAt"
       FROM parent_notifications pn
       LEFT JOIN schools s ON s.id = pn.school_id
       WHERE pn.parent_identity_id = $1
       ORDER BY pn.created_at DESC
       LIMIT $2`,
      [parentIdentityId, clampedLimit]
    );

    const unreadCount = res.rows.filter((n) => !n.isRead).length;
    return {
      unreadCount,
      notifications: res.rows.map((n) => ({
        ...n,
        createdAt:
          n.createdAt instanceof Date
            ? n.createdAt.toISOString()
            : new Date(n.createdAt).toISOString(),
      })),
    };
  });
}

export async function markParentNotificationRead(
  req: Request,
  notificationId: string
) {
  const parentIdentityId = requireParentId(req);

  return dbManager.withControlSchema(async (client) => {
    await client.query(
      `UPDATE parent_notifications
       SET is_read = TRUE,
           read_at = COALESCE(read_at, CURRENT_TIMESTAMP)
       WHERE id = $1
         AND parent_identity_id = $2`,
      [notificationId, parentIdentityId]
    );
    return { read: true, id: notificationId };
  });
}

export async function markAllParentNotificationsRead(req: Request) {
  const parentIdentityId = requireParentId(req);

  return dbManager.withControlSchema(async (client) => {
    await client.query(
      `UPDATE parent_notifications
       SET is_read = TRUE,
           read_at = COALESCE(read_at, CURRENT_TIMESTAMP)
       WHERE parent_identity_id = $1
         AND is_read = FALSE`,
      [parentIdentityId]
    );
    return { readAll: true };
  });
}

