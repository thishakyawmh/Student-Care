import { z } from 'zod';
import { dbManager } from '../../database/connection-manager';
import { createHttpError } from '../../utils/http';

export const settingKeyParamSchema = z
  .string()
  .trim()
  .regex(/^[a-z0-9._-]{2,100}$/, 'Invalid platform setting key format.');

export const upsertSettingBodySchema = z.object({
  value: z.record(z.unknown()),
});

export const auditLogsQuerySchema = z.object({
  action: z.string().trim().optional(),
  targetSchoolId: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export type AuditLogsQuery = z.infer<typeof auditLogsQuerySchema>;

export interface PlatformSettingEntry {
  settingKey: string;
  settingValue: Record<string, unknown>;
  updatedBy: string | null;
  updatedAt: string;
}

export interface ControlAuditLogEntry {
  id: string;
  adminId: string | null;
  adminEmail: string | null;
  adminName: string | null;
  action: string;
  targetSchoolId: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

function toIso(val: Date | string): string {
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

/**
 * Retrieves all configuration keys stored in `control.platform_settings`.
 */
export async function getPlatformSettings(): Promise<{
  entries: PlatformSettingEntry[];
  settingsMap: Record<string, Record<string, unknown>>;
}> {
  return dbManager.withControlSchema(async (client) => {
    const res = await client.query<{
      setting_key: string;
      setting_value: Record<string, unknown>;
      updated_by: string | null;
      updated_at: Date | string;
    }>(
      `SELECT setting_key, setting_value, updated_by, updated_at
       FROM platform_settings
       ORDER BY setting_key ASC`
    );

    const entries: PlatformSettingEntry[] = res.rows.map((row) => ({
      settingKey: row.setting_key,
      settingValue: row.setting_value ?? {},
      updatedBy: row.updated_by,
      updatedAt: toIso(row.updated_at),
    }));

    const settingsMap: Record<string, Record<string, unknown>> = {};
    for (const entry of entries) {
      settingsMap[entry.settingKey] = entry.settingValue;
    }

    return { entries, settingsMap };
  });
}

/**
 * Upserts a global configuration entry in `control.platform_settings` and writes an audit entry.
 */
export async function upsertPlatformSetting(
  rawKey: string,
  value: Record<string, unknown>,
  actorAdminId: string
): Promise<PlatformSettingEntry> {
  const parsedKey = settingKeyParamSchema.safeParse(rawKey);
  if (!parsedKey.success) {
    throw createHttpError(400, 'INVALID_SETTING_KEY', parsedKey.error.issues[0]?.message ?? 'Invalid setting key.');
  }

  const settingKey = parsedKey.data;

  return dbManager.withControlSchema(async (client) => {
    const res = await client.query<{
      setting_key: string;
      setting_value: Record<string, unknown>;
      updated_by: string | null;
      updated_at: Date | string;
    }>(
      `INSERT INTO platform_settings (setting_key, setting_value, updated_by, updated_at)
       VALUES ($1, $2::jsonb, $3, CURRENT_TIMESTAMP)
       ON CONFLICT (setting_key) DO UPDATE SET
         setting_value = EXCLUDED.setting_value,
         updated_by = EXCLUDED.updated_by,
         updated_at = CURRENT_TIMESTAMP
       RETURNING setting_key, setting_value, updated_by, updated_at`,
      [settingKey, JSON.stringify(value), actorAdminId]
    );

    await client.query(
      `INSERT INTO control_audit_logs (admin_id, action, details)
       VALUES ($1, 'PLATFORM_SETTING_UPDATED', $2::jsonb)`,
      [actorAdminId, JSON.stringify({ settingKey })]
    );

    const row = res.rows[0];
    return {
      settingKey: row.setting_key,
      settingValue: row.setting_value,
      updatedBy: row.updated_by,
      updatedAt: toIso(row.updated_at),
    };
  });
}

/**
 * Lists control-plane security and provisioning audit logs.
 */
export async function listControlAuditLogs(
  query: AuditLogsQuery
): Promise<ControlAuditLogEntry[]> {
  return dbManager.withControlSchema(async (client) => {
    const res = await client.query<{
      id: string;
      admin_id: string | null;
      admin_email: string | null;
      admin_name: string | null;
      action: string;
      target_school_id: string | null;
      details: Record<string, unknown> | null;
      created_at: Date | string;
    }>(
      `SELECT l.id,
              l.admin_id,
              a.email AS admin_email,
              a.full_name AS admin_name,
              l.action,
              l.target_school_id,
              l.details,
              l.created_at
       FROM control_audit_logs l
       LEFT JOIN platform_admins a ON a.id = l.admin_id
       WHERE ($1::text IS NULL OR l.action = $1)
         AND ($2::varchar IS NULL OR l.target_school_id = $2)
       ORDER BY l.created_at DESC
       LIMIT $3`,
      [query.action ?? null, query.targetSchoolId ?? null, query.limit]
    );

    return res.rows.map((row) => ({
      id: row.id,
      adminId: row.admin_id,
      adminEmail: row.admin_email,
      adminName: row.admin_name,
      action: row.action,
      targetSchoolId: row.target_school_id,
      details: row.details ?? {},
      createdAt: toIso(row.created_at),
    }));
  });
}

