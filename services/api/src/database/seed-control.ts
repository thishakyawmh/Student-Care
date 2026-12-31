import bcrypt from 'bcryptjs';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { dbManager } from './connection-manager';
import { runControlMigrations } from './migrator';

export interface ControlSeedSummary {
  serverCode: string;
  adminEmail: string;
  adminCreated: boolean;
  settingsSeeded: number;
}

const DEFAULT_DEV_ADMIN_EMAIL = 'admin@studentcare.lk';
const DEFAULT_DEV_ADMIN_NAME = 'Platform Super Administrator';
const DEFAULT_DEV_ADMIN_PASSWORD = 'Admin@StudentCare2026!';

function resolveServerMetadata(): {
  serverCode: string;
  host: string;
  port: number;
  databaseName: string;
  sslEnabled: boolean;
} {
  if (env.DATABASE_URL) {
    const parsed = new URL(env.DATABASE_URL);
    return {
      serverCode: 'supabase-ap-south-1-primary',
      host: parsed.hostname,
      port: parsed.port ? Number(parsed.port) : 5432,
      databaseName: parsed.pathname.replace(/^\//, '') || 'postgres',
      sslEnabled: env.DB_SSL || env.CONTROL_DB_SSL,
    };
  }

  return {
    serverCode: 'local-postgres-primary',
    host: env.CONTROL_DB_HOST,
    port: env.CONTROL_DB_PORT,
    databaseName: env.CONTROL_DB_NAME,
    sslEnabled: env.DB_SSL || env.CONTROL_DB_SSL,
  };
}

function resolveSeedAdminConfig(): { email: string; fullName: string; password: string } {
  const email = process.env.SEED_PLATFORM_ADMIN_EMAIL?.trim() || DEFAULT_DEV_ADMIN_EMAIL;
  const fullName = process.env.SEED_PLATFORM_ADMIN_NAME?.trim() || DEFAULT_DEV_ADMIN_NAME;
  const password = process.env.SEED_PLATFORM_ADMIN_PASSWORD?.trim();

  if (!password) {
    if (env.NODE_ENV === 'production') {
      throw new Error(
        'SEED_PLATFORM_ADMIN_PASSWORD must be explicitly configured when seeding in production.'
      );
    }
    return { email, fullName, password: DEFAULT_DEV_ADMIN_PASSWORD };
  }

  return { email, fullName, password };
}

/**
 * Idempotently seeds baseline metadata into the `control` schema:
 * 1. Primary Supabase / PostgreSQL server entry in `database_servers` (without secrets)
 * 2. Initial Platform Super Admin account in `platform_admins`
 * 3. Baseline platform configuration keys in `platform_settings`
 */
export async function seedControlDatabase(): Promise<ControlSeedSummary> {
  const serverMeta = resolveServerMetadata();
  const adminConfig = resolveSeedAdminConfig();
  const passwordHash = await bcrypt.hash(adminConfig.password, 12);

  return dbManager.withControlSchema(async (client) => {
    await client.query(
      `INSERT INTO database_servers (
         server_code, host, port, database_name, ssl_enabled, max_tenant_limit, is_active
       ) VALUES ($1, $2, $3, $4, $5, 500, TRUE)
       ON CONFLICT (server_code) DO UPDATE SET
         host = EXCLUDED.host,
         port = EXCLUDED.port,
         database_name = EXCLUDED.database_name,
         ssl_enabled = EXCLUDED.ssl_enabled,
         updated_at = CURRENT_TIMESTAMP`,
      [
        serverMeta.serverCode,
        serverMeta.host,
        serverMeta.port,
        serverMeta.databaseName,
        serverMeta.sslEnabled,
      ]
    );

    const adminInsert = await client.query<{ id: string }>(
      `INSERT INTO platform_admins (
         email, full_name, role, permissions, password_hash, is_active
       ) VALUES ($1, $2, 'SUPER_ADMIN', '["*"]'::jsonb, $3, TRUE)
       ON CONFLICT (email) DO NOTHING
       RETURNING id`,
      [adminConfig.email.toLowerCase(), adminConfig.fullName, passwordHash]
    );

    const defaultSettings: Array<{ key: string; value: Record<string, unknown> }> = [
      {
        key: 'system.identity',
        value: {
          platformName: 'Student Care Sri Lanka',
          defaultTimezone: env.DEFAULT_TIMEZONE,
          supportEmail: 'support@studentcare.lk',
        },
      },
      {
        key: 'provisioning.defaults',
        value: {
          defaultMaxRetries: 3,
          autoActivateTenants: true,
          schemaPrefix: 'sc_school_',
        },
      },
    ];

    let settingsSeeded = 0;
    for (const item of defaultSettings) {
      const res = await client.query(
        `INSERT INTO platform_settings (setting_key, setting_value)
         VALUES ($1, $2::jsonb)
         ON CONFLICT (setting_key) DO NOTHING`,
        [item.key, JSON.stringify(item.value)]
      );
      settingsSeeded += res.rowCount ?? 0;
    }

    return {
      serverCode: serverMeta.serverCode,
      adminEmail: adminConfig.email.toLowerCase(),
      adminCreated: (adminInsert.rowCount ?? 0) > 0,
      settingsSeeded,
    };
  });
}

async function runCli(): Promise<void> {
  try {
    const migrations = await runControlMigrations();
    const seedSummary = await seedControlDatabase();
    logger.info('Control schema migration & seed completed', {
      migrationsApplied: migrations.filter((m) => m.status === 'APPLIED').length,
      migrationsSkipped: migrations.filter((m) => m.status === 'SKIPPED').length,
      ...seedSummary,
    });
  } finally {
    await dbManager.closeAll();
  }
}

if (require.main === module) {
  runCli().catch((err: unknown) => {
    logger.error('Control database seed failed', err);
    process.exitCode = 1;
  });
}

