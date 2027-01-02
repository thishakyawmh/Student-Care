import { Pool, PoolClient, PoolConfig } from 'pg';
import { env } from '../config/env';
import { logger } from '../config/logger';

/**
 * Safe Schema-per-Tenant Database Routing & Connection Manager (Supabase / PostgreSQL).
 *
 * Implements architectural boundaries:
 * 1. Single shared PostgreSQL pool connected to Supabase (`DATABASE_URL` or fallback host/db).
 * 2. Dedicated `control` schema for global school registry, provisioning jobs, and parent associations.
 * 3. Dedicated `sc_school_<school_id>` PostgreSQL schema per school institution.
 * 4. Strict security: Schema names are NEVER accepted from clients. They are deterministically
 *    derived server-side from verified JWT school IDs and isolated per transaction using
 *    `SET LOCAL search_path`.
 */
export class DatabaseRoutingManager {
  private pool: Pool | null = null;

  // Pattern for valid school identifier: lowercase alphanumeric + underscores, max 53 chars
  // so `sc_school_<id>` stays <= 63 bytes (PostgreSQL NAMEDATALEN - 1).
  private static readonly SCHOOL_ID_REGEX = /^[a-z0-9_]{3,53}$/;
  private static readonly SCHOOL_SCHEMA_PREFIX = 'sc_school_';

  /**
   * Returns or initializes the shared Supabase / PostgreSQL connection pool.
   */
  public getPool(): Pool {
    if (!this.pool) {
      const useSsl = env.DB_SSL || env.CONTROL_DB_SSL;
      const minPool = env.NODE_ENV === 'test' ? 0 : Math.min(2, env.DB_POOL_MAX);
      const config: PoolConfig = env.DATABASE_URL
        ? {
            connectionString: env.DATABASE_URL,
            ssl: useSsl ? { rejectUnauthorized: false } : false,
            keepAlive: true,
            keepAliveInitialDelayMillis: 10000,
            min: minPool,
            max: env.DB_POOL_MAX,
            idleTimeoutMillis: env.DB_IDLE_TIMEOUT_MS,
            connectionTimeoutMillis: env.DB_CONNECTION_TIMEOUT_MS,
          }
        : {
            host: env.CONTROL_DB_HOST,
            port: env.CONTROL_DB_PORT,
            database: env.CONTROL_DB_NAME,
            user: env.CONTROL_DB_USER,
            password: env.CONTROL_DB_PASSWORD,
            ssl: useSsl ? { rejectUnauthorized: false } : false,
            keepAlive: true,
            keepAliveInitialDelayMillis: 10000,
            min: minPool,
            max: env.DB_POOL_MAX || env.CONTROL_DB_POOL_MAX,
            idleTimeoutMillis: env.DB_IDLE_TIMEOUT_MS,
            connectionTimeoutMillis: env.DB_CONNECTION_TIMEOUT_MS,
          };

      logger.info('Initializing Supabase / PostgreSQL connection pool', {
        mode: env.DATABASE_URL ? 'connection_string' : 'discrete_params',
        controlSchema: env.DB_SCHEMA_CONTROL,
        ssl: useSsl,
        maxPool: config.max,
      });

      this.pool = new Pool(config);
      this.pool.on('error', (err) => {
        logger.error('Unexpected error on idle PostgreSQL client', err);
      });
    }

    return this.pool;
  }

  /**
   * Validates a verified schoolId and returns its deterministic PostgreSQL schema name.
   */
  public getSchoolSchemaName(schoolId: string): string {
    if (!DatabaseRoutingManager.SCHOOL_ID_REGEX.test(schoolId)) {
      throw new Error(`Invalid school identifier format: '${schoolId}'`);
    }
    return `${DatabaseRoutingManager.SCHOOL_SCHEMA_PREFIX}${schoolId}`;
  }

  /**
   * Executes a callback inside a transaction scoped to a validated PostgreSQL schema.
   * Using `SET LOCAL search_path` guarantees isolation across pooled connections
   * (including Supabase Supavisor transaction mode on port 6543).
   */
  public async withSchema<T>(
    schemaName: string,
    fn: (client: PoolClient) => Promise<T>
  ): Promise<T> {
    if (!/^[a-z_][a-z0-9_]{0,62}$/.test(schemaName)) {
      throw new Error(`Invalid PostgreSQL schema identifier: '${schemaName}'`);
    }

    const client = await this.getPool().connect();
    try {
      await client.query(`BEGIN; SET LOCAL search_path TO "${schemaName}", public`);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        logger.error('Failed to rollback transaction', rollbackError);
      }
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Executes a transaction scoped to the Central Control schema (`control`).
   */
  public async withControlSchema<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    return this.withSchema(env.DB_SCHEMA_CONTROL, fn);
  }

  /**
   * Executes a transaction scoped to the verified school tenant's isolated schema (`sc_school_<id>`).
   */
  public async withSchoolSchema<T>(
    schoolId: string,
    fn: (client: PoolClient) => Promise<T>
  ): Promise<T> {
    const schemaName = this.getSchoolSchemaName(schoolId);
    return this.withSchema(schemaName, fn);
  }

  /**
   * Pre-warms TLS/TCP database connections on server startup so the first user request is fast.
   */
  public async warmup(): Promise<void> {
    try {
      const start = Date.now();
      await this.getPool().query('SELECT 1');
      logger.info('Database connection pool warmed up', { latencyMs: Date.now() - start });
    } catch (err) {
      logger.warn('Database warmup skipped or failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  /**
   * Gracefully closes the shared PostgreSQL connection pool.
   */
  public async closeAll(): Promise<void> {
    logger.info('Shutting down PostgreSQL connection pool...');

    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }

    logger.info('PostgreSQL connection pool closed successfully.');
  }
}

export const dbManager = new DatabaseRoutingManager();
