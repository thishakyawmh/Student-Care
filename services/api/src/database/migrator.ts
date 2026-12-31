import fs from 'fs/promises';
import path from 'path';
import { PoolClient } from 'pg';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { dbManager } from './connection-manager';

export interface MigrationResult {
  version: string;
  name: string;
  status: 'APPLIED' | 'SKIPPED';
  executionTimeMs: number;
}

const VALID_SCHEMA_REGEX = /^[a-z_][a-z0-9_]{0,62}$/;

/**
 * Reads and executes ordered `.sql` migrations inside an isolated PostgreSQL schema.
 * Safe for Supabase transaction-mode pooling because schema creation, tracking table check,
 * SQL execution, and `SET LOCAL search_path` run inside a single transaction.
 */
async function ensureSchemaAndRunMigrations(
  schemaName: string,
  migrationsDir: string
): Promise<MigrationResult[]> {
  if (!VALID_SCHEMA_REGEX.test(schemaName)) {
    throw new Error(`Invalid PostgreSQL schema identifier: '${schemaName}'`);
  }

  let fileNames: string[];
  try {
    fileNames = (await fs.readdir(migrationsDir))
      .filter((f) => f.endsWith('.sql'))
      .sort();
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') {
      logger.warn(`Migrations directory not found, skipping: ${migrationsDir}`);
      return [];
    }
    throw err;
  }

  if (fileNames.length === 0) {
    return [];
  }

  const results: MigrationResult[] = [];
  const client: PoolClient = await dbManager.getPool().connect();

  try {
    await client.query('BEGIN');
    await client.query(`CREATE SCHEMA IF NOT EXISTS "${schemaName}"`);
    await client.query(`SET LOCAL search_path TO "${schemaName}", public`);
    await client.query(`
      CREATE TABLE IF NOT EXISTS "${schemaName}".schema_migrations (
        version VARCHAR(50) PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        execution_time_ms INT NOT NULL DEFAULT 0,
        executed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    const appliedRes = await client.query<{ version: string }>(
      `SELECT version FROM "${schemaName}".schema_migrations`
    );
    const appliedVersions = new Set(appliedRes.rows.map((r) => r.version));

    for (const fileName of fileNames) {
      const match = fileName.match(/^([0-9a-zA-Z]+)_(.+)\.sql$/);
      const version = match ? match[1] : fileName.replace(/\.sql$/, '');
      const migrationName = match ? match[2] : version;

      if (appliedVersions.has(version)) {
        results.push({
          version,
          name: migrationName,
          status: 'SKIPPED',
          executionTimeMs: 0,
        });
        continue;
      }

      const sql = await fs.readFile(path.join(migrationsDir, fileName), 'utf8');
      const startMs = Date.now();
      await client.query(sql);
      const executionTimeMs = Date.now() - startMs;

      await client.query(
        `INSERT INTO "${schemaName}".schema_migrations (version, name, execution_time_ms)
         VALUES ($1, $2, $3)`,
        [version, migrationName, executionTimeMs]
      );

      logger.info(`Applied migration ${fileName} to schema '${schemaName}'`, {
        version,
        executionTimeMs,
      });

      results.push({
        version,
        name: migrationName,
        status: 'APPLIED',
        executionTimeMs,
      });
    }

    await client.query('COMMIT');
    return results;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      logger.error(`Failed to rollback migrations on schema '${schemaName}'`, rollbackErr);
    }
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Runs all Central Control schema SQL migrations (`src/migrations/control/*.sql`).
 */
export async function runControlMigrations(
  migrationsDir = path.resolve(__dirname, '../migrations/control')
): Promise<MigrationResult[]> {
  return ensureSchemaAndRunMigrations(env.DB_SCHEMA_CONTROL, migrationsDir);
}

/**
 * Runs all tenant schema SQL migrations (`src/migrations/tenant/*.sql`) for a verified schoolId.
 */
export async function runTenantMigrations(
  schoolId: string,
  migrationsDir = path.resolve(__dirname, '../migrations/tenant')
): Promise<MigrationResult[]> {
  const schemaName = dbManager.getSchoolSchemaName(schoolId);
  return ensureSchemaAndRunMigrations(schemaName, migrationsDir);
}

