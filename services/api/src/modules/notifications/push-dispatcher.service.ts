import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { dbManager } from '../../database/connection-manager';

export interface GateScanDispatchParams {
  schoolId: string;
  studentId: string;
  studentName: string;
  admissionNo?: string;
  scanDirection: 'IN' | 'OUT';
  scannedAt: Date;
  attendanceStatus: 'PRESENT' | 'LATE';
  lateMinutes: number;
  deviceLabel: string;
}

export interface GateScanDispatchResult {
  recipientsCount: number;
  notificationsCreated: number;
  pushSentCount: number;
}

interface LinkedParentRow {
  parent_identity_id: string;
}

interface PushTokenRow {
  parent_identity_id: string;
  expo_push_token: string;
}

function formatColomboTime(date: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: env.DEFAULT_TIMEZONE || 'Asia/Colombo',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

/**
 * Persists arrival/departure alerts in `control.parent_notifications` for every
 * linked parent of the scanned student and forwards payloads to registered
 * Expo Push Tokens (`https://exp.host/--/api/v2/push/send`).
 */
export async function dispatchGateScanNotifications(
  params: GateScanDispatchParams
): Promise<GateScanDispatchResult> {
  const timeLabel = formatColomboTime(params.scannedAt);
  const notificationType =
    params.scanDirection === 'IN' ? 'GATE_ARRIVAL' : 'GATE_DEPARTURE';

  const { schoolName, parentIds, tokensByParent } = await dbManager.withControlSchema(
    async (client) => {
      const schoolRes = await client.query<{ name: string }>(
        `SELECT name FROM schools WHERE id = $1 LIMIT 1`,
        [params.schoolId]
      );
      const parentsRes = await client.query<LinkedParentRow>(
        `SELECT DISTINCT parent_identity_id
         FROM parent_student_associations
         WHERE school_id = $1
           AND school_student_id = $2
           AND is_active = TRUE`,
        [params.schoolId, params.studentId]
      );

      const ids = parentsRes.rows.map((r) => r.parent_identity_id);
      const tokenMap = new Map<string, string[]>();

      if (ids.length > 0) {
        const tokensRes = await client.query<PushTokenRow>(
          `SELECT parent_identity_id, expo_push_token
           FROM parent_push_tokens
           WHERE parent_identity_id = ANY($1::uuid[])
             AND is_active = TRUE`,
          [ids]
        );
        for (const row of tokensRes.rows) {
          const list = tokenMap.get(row.parent_identity_id) ?? [];
          list.push(row.expo_push_token);
          tokenMap.set(row.parent_identity_id, list);
        }
      }

      return {
        schoolName: schoolRes.rows[0]?.name ?? 'Student Care School',
        parentIds: ids,
        tokensByParent: tokenMap,
      };
    }
  );

  if (parentIds.length === 0) {
    return { recipientsCount: 0, notificationsCreated: 0, pushSentCount: 0 };
  }

  const title =
    params.scanDirection === 'IN'
      ? params.attendanceStatus === 'LATE'
        ? `Late Arrival: ${params.studentName}`
        : `Arrival Alert: ${params.studentName}`
      : `Departure Alert: ${params.studentName}`;

  const body =
    params.scanDirection === 'IN'
      ? params.attendanceStatus === 'LATE'
        ? `${params.studentName} checked in at ${schoolName} at ${timeLabel} (${params.lateMinutes} min late via ${params.deviceLabel}).`
        : `${params.studentName} arrived safely at ${schoolName} at ${timeLabel} (${params.deviceLabel}).`
      : `${params.studentName} departed ${schoolName} at ${timeLabel} (${params.deviceLabel}).`;

  const payloadData = {
    type: notificationType,
    schoolId: params.schoolId,
    schoolName,
    studentId: params.studentId,
    studentName: params.studentName,
    admissionNo: params.admissionNo ?? null,
    scanDirection: params.scanDirection,
    scannedAt: params.scannedAt.toISOString(),
    timeLabel,
    attendanceStatus: params.attendanceStatus,
    lateMinutes: params.lateMinutes,
    deviceLabel: params.deviceLabel,
  };

  // Insert in-app/push history records and track IDs needing Expo Push delivery
  const notificationIdsByParent = new Map<string, string>();
  await dbManager.withControlSchema(async (client) => {
    for (const parentId of parentIds) {
      const hasTokens = (tokensByParent.get(parentId)?.length ?? 0) > 0;
      const initialStatus = hasTokens ? 'PENDING' : 'SKIPPED_NO_TOKEN';
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO parent_notifications (
           parent_identity_id, school_id, school_student_id,
           notification_type, title, body, data, push_status
         ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
         RETURNING id`,
        [
          parentId,
          params.schoolId,
          params.studentId,
          notificationType,
          title,
          body,
          JSON.stringify(payloadData),
          initialStatus,
        ]
      );
      if (inserted.rows[0]?.id) {
        notificationIdsByParent.set(parentId, inserted.rows[0].id);
      }
    }
  });

  // Deliver remote push notifications to registered Expo push tokens
  const pushMessages: Array<{
    parentId: string;
    notificationId: string;
    to: string;
  }> = [];

  for (const parentId of parentIds) {
    const tokens = tokensByParent.get(parentId) ?? [];
    const notificationId = notificationIdsByParent.get(parentId);
    if (!notificationId || tokens.length === 0) continue;

    for (const token of tokens) {
      if (
        token.startsWith('ExponentPushToken[') ||
        token.startsWith('ExpoPushToken[')
      ) {
        pushMessages.push({ parentId, notificationId, to: token });
      }
    }
  }

  let pushSentCount = 0;
  if (pushMessages.length > 0 && env.NODE_ENV !== 'test') {
    try {
      const response = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Accept-encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(
          pushMessages.map((msg) => ({
            to: msg.to,
            sound: 'default',
            title,
            body,
            data: { ...payloadData, notificationId: msg.notificationId },
            priority: 'high',
          }))
        ),
        signal: AbortSignal.timeout(4000),
      });

      const ok = response.ok;
      const errText = ok ? null : `Expo Push HTTP ${response.status}`;
      if (ok) {
        pushSentCount = pushMessages.length;
      }

      const uniqueNotifIds = Array.from(
        new Set(pushMessages.map((m) => m.notificationId))
      );
      await dbManager.withControlSchema(async (client) => {
        await client.query(
          `UPDATE parent_notifications
           SET push_status = $1,
               push_error = $2
           WHERE id = ANY($3::uuid[])`,
          [ok ? 'SENT' : 'FAILED', errText, uniqueNotifIds]
        );
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.warn('Expo push delivery failed (in-app alert still saved)', {
        error: message,
      });
      const uniqueNotifIds = Array.from(
        new Set(pushMessages.map((m) => m.notificationId))
      );
      await dbManager.withControlSchema(async (client) => {
        await client.query(
          `UPDATE parent_notifications
           SET push_status = 'FAILED',
               push_error = $1
           WHERE id = ANY($2::uuid[])`,
          [message.slice(0, 250), uniqueNotifIds]
        );
      });
    }
  }

  return {
    recipientsCount: parentIds.length,
    notificationsCreated: notificationIdsByParent.size,
    pushSentCount,
  };
}

