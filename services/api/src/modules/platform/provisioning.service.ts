import { PoolClient } from 'pg';
import type {
  ProvisioningJobStatus,
  ProvisioningJobSummary,
  ProvisioningStep,
  SchoolStatus,
} from '@student-care/shared-types';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { dbManager } from '../../database/connection-manager';
import { runTenantMigrations } from '../../database/migrator';
import {
  type AdminInvitationPayload,
  buildAdminInvitation,
} from '../auth/activation.service';
import { generateOpaqueToken, hashPassword } from '../auth/token.util';

export interface ProvisionSchoolRequest {
  schoolId: string;
  adminEmail: string;
  adminFullName: string;
  adminPassword?: string;
  createdByAdminId: string;
}

export interface ProvisionExecutionResult {
  job: ProvisioningJobSummary;
  activationToken?: string;
  migrationsApplied: number;
  verifiedTableCount: number;
}

interface ProvisioningJobRow {
  id: string;
  school_id: string;
  server_id: string | null;
  target_schema_name: string;
  status: ProvisioningJobStatus;
  current_step: ProvisioningStep;
  retry_count: number;
  max_retries: number;
  step_payload: {
    adminEmail?: string;
    adminFullName?: string;
    adminPasswordHash?: string;
    adminInvitation?: AdminInvitationPayload;
    verification?: {
      schemaExists: boolean;
      tableCount: number;
      verifiedAt: string;
    };
  } | null;
  failure_reason: string | null;
  started_at: Date | string | null;
  completed_at: Date | string | null;
  created_at: Date | string;
}

interface SchoolProvisionTargetRow {
  id: string;
  code?: string;
  name: string;
  contact_email?: string | null;
  contact_phone?: string | null;
  timezone: string;
  status: SchoolStatus;
  server_id: string | null;
  schema_name: string;
}

function createProvisioningError(
  statusCode: number,
  code: string,
  message: string
): Error & { statusCode: number; code: string } {
  const err = new Error(message) as Error & { statusCode: number; code: string };
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

function toIsoString(val: Date | string | null | undefined): string | undefined {
  if (!val) {
    return undefined;
  }
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function mapJobRow(row: ProvisioningJobRow): ProvisioningJobSummary {
  return {
    id: row.id,
    schoolId: row.school_id,
    targetSchemaName: row.target_schema_name,
    status: row.status,
    currentStep: row.current_step,
    retryCount: row.retry_count,
    failureReason: row.failure_reason ?? undefined,
    startedAt: toIsoString(row.started_at),
    completedAt: toIsoString(row.completed_at),
    createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
  };
}

async function tableExistsInCurrentSchema(
  client: PoolClient,
  tableName: string
): Promise<boolean> {
  const res = await client.query<{ exists: boolean }>(
    `SELECT to_regclass($1) IS NOT NULL AS exists`,
    [tableName]
  );
  return Boolean(res.rows[0]?.exists);
}

async function seedTenantDefaultsIfTablesExist(
  client: PoolClient,
  params: {
    schoolId: string;
    schoolCode: string;
    schoolName: string;
    contactEmail?: string | null;
    contactPhone?: string | null;
    timezone: string;
    adminEmail?: string;
    adminFullName?: string;
    adminPasswordHash?: string;
    invitation?: AdminInvitationPayload;
  }
): Promise<void> {
  if (await tableExistsInCurrentSchema(client, 'school_settings')) {
    await client.query(
      `INSERT INTO school_settings (
         school_name, school_code, principal_name, email, phone, timezone
       ) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (school_code) DO NOTHING`,
      [
        params.schoolName,
        params.schoolCode,
        params.adminFullName || params.invitation?.fullName || null,
        params.contactEmail || params.adminEmail || params.invitation?.email || null,
        params.contactPhone || null,
        params.timezone || env.DEFAULT_TIMEZONE,
      ]
    );
  }

  if (await tableExistsInCurrentSchema(client, 'attendance_settings')) {
    await client.query(
      `INSERT INTO attendance_settings DEFAULT VALUES
       ON CONFLICT DO NOTHING`
    );
  }

  if (await tableExistsInCurrentSchema(client, 'academic_years')) {
    const yearLabel = `${new Date().getUTCFullYear()}`;
    await client.query(
      `INSERT INTO academic_years (year_label, is_current)
       VALUES ($1, TRUE)
       ON CONFLICT (year_label) DO NOTHING`,
      [yearLabel]
    );
  }

  if (await tableExistsInCurrentSchema(client, 'divisions')) {
    for (const divName of ['PRIMARY', 'SECONDARY', 'TERTIARY']) {
      await client.query(
        `INSERT INTO divisions (name)
         VALUES ($1)
         ON CONFLICT (name) DO NOTHING`,
        [divName]
      );
    }
  }

  if (await tableExistsInCurrentSchema(client, 'roles')) {
    const baselineRoles = [
      { name: 'Main Administrator', isSystem: true, description: 'Full institutional authority' },
      { name: 'Teacher', isSystem: true, description: 'Classroom attendance and marks entry' },
      { name: 'Section Head', isSystem: false, description: 'Section supervision and publishing' },
    ];
    for (const role of baselineRoles) {
      await client.query(
        `INSERT INTO roles (name, is_system, description)
         VALUES ($1, $2, $3)
         ON CONFLICT (name) DO NOTHING`,
        [role.name, role.isSystem, role.description]
      );
    }
  }

  if (await tableExistsInCurrentSchema(client, 'users')) {
    let seededUserId: string | undefined;

    if (params.adminPasswordHash && params.adminEmail) {
      const userRes = await client.query<{ id: string }>(
        `INSERT INTO users (
           staff_id, email, password_hash, full_name, is_primary_admin, is_active
         ) VALUES ('EMP-ADMIN-001', $1, $2, $3, TRUE, TRUE)
         ON CONFLICT (email) DO UPDATE SET
           password_hash = EXCLUDED.password_hash,
           full_name = EXCLUDED.full_name,
           is_primary_admin = TRUE,
           is_active = TRUE,
           updated_at = CURRENT_TIMESTAMP
         RETURNING id`,
        [
          params.adminEmail.trim().toLowerCase(),
          params.adminPasswordHash,
          params.adminFullName?.trim() || 'School Administrator',
        ]
      );
      seededUserId = userRes.rows[0]?.id;
    } else if (params.invitation) {
      // Fallback for token-based provisioning when no upfront password was set
      const placeholderHash = await hashPassword(generateOpaqueToken(24));
      const userRes = await client.query<{ id: string }>(
        `INSERT INTO users (
           staff_id, email, password_hash, full_name, is_primary_admin, is_active
         ) VALUES ($1, $2, $3, $4, TRUE, FALSE)
         ON CONFLICT (email) DO NOTHING
         RETURNING id`,
        [
          params.invitation.staffId,
          params.invitation.email,
          placeholderHash,
          params.invitation.fullName,
        ]
      );
      seededUserId = userRes.rows[0]?.id;
    }

    if (seededUserId && (await tableExistsInCurrentSchema(client, 'user_roles'))) {
      await client.query(
        `INSERT INTO user_roles (user_id, role_id)
         SELECT $1, id
         FROM roles
         WHERE name = 'Main Administrator'
         ON CONFLICT DO NOTHING`,
        [seededUserId]
      );
    }
  }
}

async function updateJobCheckpoint(
  jobId: string,
  step: ProvisioningStep,
  status: ProvisioningJobStatus = 'IN_PROGRESS',
  payloadPatch?: Record<string, unknown>
): Promise<void> {
  await dbManager.withControlSchema(async (client) => {
    await client.query(
      `UPDATE provisioning_jobs
       SET current_step = $2::provisioning_step_enum,
           status = $3::job_status_enum,
           started_at = COALESCE(started_at, CURRENT_TIMESTAMP),
           step_payload = CASE
             WHEN $4::jsonb IS NULL THEN step_payload
             ELSE step_payload || $4::jsonb
           END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [jobId, step, status, payloadPatch ? JSON.stringify(payloadPatch) : null]
    );
  });
}

/**
 * Queues a provisioning job and immediately executes the idempotent CREATE SCHEMA
 * provisioning pipeline for a pending or registered school.
 */
export async function queueAndExecuteProvisioning(
  request: ProvisionSchoolRequest
): Promise<ProvisionExecutionResult> {
  const schemaName = dbManager.getSchoolSchemaName(request.schoolId);

  const createdJob = await dbManager.withControlSchema(async (client) => {
    const schoolRes = await client.query<SchoolProvisionTargetRow>(
      `SELECT id, name, timezone, status, server_id, schema_name
       FROM schools
       WHERE id = $1
       LIMIT 1`,
      [request.schoolId]
    );

    const school = schoolRes.rows[0] ?? null;
    if (!school) {
      throw createProvisioningError(404, 'SCHOOL_NOT_FOUND', `School '${request.schoolId}' not found.`);
    }

    if (school.schema_name !== schemaName) {
      throw createProvisioningError(500, 'SCHEMA_MISMATCH', 'School registry schema name mismatch.');
    }

    const activeJobRes = await client.query<{ id: string }>(
      `SELECT id
       FROM provisioning_jobs
       WHERE school_id = $1
         AND status IN ('QUEUED', 'IN_PROGRESS')
       LIMIT 1`,
      [request.schoolId]
    );

    if (activeJobRes.rows.length > 0) {
      throw createProvisioningError(
        409,
        'PROVISIONING_IN_PROGRESS',
        'A provisioning job is already queued or in progress for this school.'
      );
    }

    const adminPasswordHash = request.adminPassword
      ? await hashPassword(request.adminPassword)
      : undefined;

    const jobRes = await client.query<ProvisioningJobRow>(
      `INSERT INTO provisioning_jobs (
         school_id, server_id, target_schema_name, status, current_step,
         step_payload, created_by_admin
       ) VALUES ($1, $2, $3, 'QUEUED', 'JOB_INITIALIZED', $4::jsonb, $5)
       RETURNING id, school_id, server_id, target_schema_name, status, current_step,
                 retry_count, max_retries, step_payload, failure_reason,
                 started_at, completed_at, created_at`,
      [
        school.id,
        school.server_id,
        schemaName,
        JSON.stringify({
          adminEmail: request.adminEmail.trim().toLowerCase(),
          adminFullName: request.adminFullName.trim(),
          ...(adminPasswordHash ? { adminPasswordHash } : {}),
        }),
        request.createdByAdminId,
      ]
    );

    return jobRes.rows[0];
  });

  return executeProvisioningJob(createdJob.id, request.createdByAdminId);
}

/**
 * Executes or resumes an idempotent `CREATE SCHEMA` provisioning workflow by job ID.
 * Safe for repeated invocations under Supabase Transaction Pooler (`:6543`).
 */
export async function executeProvisioningJob(
  jobId: string,
  actorAdminId?: string
): Promise<ProvisionExecutionResult> {
  const initialState = await dbManager.withControlSchema(async (client) => {
    const res = await client.query<ProvisioningJobRow>(
      `SELECT id, school_id, server_id, target_schema_name, status, current_step,
              retry_count, max_retries, step_payload, failure_reason,
              started_at, completed_at, created_at
       FROM provisioning_jobs
       WHERE id = $1
       LIMIT 1`,
      [jobId]
    );

    const job = res.rows[0] ?? null;
    if (!job) {
      throw createProvisioningError(404, 'PROVISIONING_JOB_NOT_FOUND', `Provisioning job '${jobId}' not found.`);
    }

    if (job.status === 'COMPLETED') {
      return { alreadyCompleted: true as const, job, school: null };
    }

    const schoolRes = await client.query<SchoolProvisionTargetRow>(
      `SELECT id, code, name, contact_email, contact_phone, timezone, status, server_id, schema_name
       FROM schools
       WHERE id = $1
       LIMIT 1`,
      [job.school_id]
    );

    const school = schoolRes.rows[0];
    if (!school) {
      throw createProvisioningError(404, 'SCHOOL_NOT_FOUND', `School '${job.school_id}' not found.`);
    }

    return { alreadyCompleted: false as const, job, school };
  });

  if (initialState.alreadyCompleted) {
    return {
      job: mapJobRow(initialState.job),
      migrationsApplied: 0,
      verifiedTableCount: initialState.job.step_payload?.verification?.tableCount ?? 0,
    };
  }

  const { job, school } = initialState;
  const schemaName = dbManager.getSchoolSchemaName(school.id);

  try {
    // Step 1: Idempotent PostgreSQL schema creation
    await updateJobCheckpoint(job.id, 'SCHEMA_CREATION', 'IN_PROGRESS');
    await dbManager.withControlSchema(async (client) => {
      await client.query(`CREATE SCHEMA IF NOT EXISTS "${schemaName}"`);
    });

    // Step 2: Versioned tenant SQL migrations + central audit log
    await updateJobCheckpoint(job.id, 'SCHEMA_MIGRATION', 'IN_PROGRESS');
    const migrationResults = await runTenantMigrations(school.id);
    const appliedMigrations = migrationResults.filter((m) => m.status === 'APPLIED');

    if (appliedMigrations.length > 0) {
      await dbManager.withControlSchema(async (client) => {
        for (const migration of appliedMigrations) {
          await client.query(
            `INSERT INTO tenant_migration_logs (
               school_id, migration_version, migration_name, execution_time_ms, success
             ) VALUES ($1, $2, $3, $4, TRUE)
             ON CONFLICT (school_id, migration_version) DO UPDATE SET
               execution_time_ms = EXCLUDED.execution_time_ms,
               success = TRUE,
               error_message = NULL,
               executed_at = CURRENT_TIMESTAMP`,
            [school.id, migration.version, migration.name, migration.executionTimeMs]
          );
        }
      });
    }

    // Step 3: Default institutional data + Primary Admin setup
    const directPasswordHash = job.step_payload?.adminPasswordHash;
    let invitation = job.step_payload?.adminInvitation;
    let rawActivationToken: string | undefined;

    if (
      !directPasswordHash &&
      !invitation &&
      job.step_payload?.adminEmail &&
      job.step_payload?.adminFullName
    ) {
      const built = buildAdminInvitation({
        email: job.step_payload.adminEmail,
        fullName: job.step_payload.adminFullName,
      });
      invitation = built.invitation;
      rawActivationToken = built.rawToken;
    }

    await updateJobCheckpoint(
      job.id,
      'DEFAULT_DATA_SEEDING',
      'IN_PROGRESS',
      !directPasswordHash && invitation ? { adminInvitation: invitation } : undefined
    );

    await dbManager.withSchoolSchema(school.id, async (client) => {
      await seedTenantDefaultsIfTablesExist(client, {
        schoolId: school.id,
        schoolCode: school.code || school.id,
        schoolName: school.name,
        contactEmail: school.contact_email,
        contactPhone: school.contact_phone,
        timezone: school.timezone,
        adminEmail: job.step_payload?.adminEmail,
        adminFullName: job.step_payload?.adminFullName,
        adminPasswordHash: directPasswordHash,
        invitation: directPasswordHash ? undefined : invitation,
      });
    });

    // Step 4: Schema & connectivity verification
    await updateJobCheckpoint(job.id, 'INTEGRITY_VERIFICATION', 'IN_PROGRESS');
    const tableCount = await dbManager.withSchoolSchema(school.id, async (client) => {
      const schemaCheck = await client.query<{ schema_name: string }>(
        `SELECT schema_name
         FROM information_schema.schemata
         WHERE schema_name = $1
         LIMIT 1`,
        [schemaName]
      );
      if (schemaCheck.rows.length === 0) {
        throw new Error(`Tenant schema '${schemaName}' verification failed.`);
      }

      const tablesRes = await client.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total
         FROM information_schema.tables
         WHERE table_schema = $1
           AND table_type = 'BASE TABLE'`,
        [schemaName]
      );
      return Number(tablesRes.rows[0]?.total ?? 0);
    });

    // Step 5: Atomic school & job activation in `control`
    const completedJob = await dbManager.withControlSchema(async (client) => {
      await client.query(
        `UPDATE schools
         SET status = 'ACTIVE',
             provisioned_at = COALESCE(provisioned_at, CURRENT_TIMESTAMP),
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [school.id]
      );

      const verificationPayload = {
        verification: {
          schemaExists: true,
          tableCount,
          verifiedAt: new Date().toISOString(),
        },
      };

      const jobUpdate = await client.query<ProvisioningJobRow>(
        `UPDATE provisioning_jobs
         SET status = 'COMPLETED',
             current_step = 'TENANT_ACTIVATION',
             failure_reason = NULL,
             step_payload = step_payload || $2::jsonb,
             completed_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING id, school_id, server_id, target_schema_name, status, current_step,
                   retry_count, max_retries, step_payload, failure_reason,
                   started_at, completed_at, created_at`,
        [job.id, JSON.stringify(verificationPayload)]
      );

      await client.query(
        `INSERT INTO control_audit_logs (admin_id, action, target_school_id, details)
         VALUES ($1, 'SCHOOL_PROVISIONED', $2, $3::jsonb)`,
        [
          actorAdminId ?? null,
          school.id,
          JSON.stringify({
            jobId: job.id,
            schemaName,
            migrationsApplied: appliedMigrations.length,
            verifiedTableCount: tableCount,
          }),
        ]
      );

      return jobUpdate.rows[0];
    });

    return {
      job: mapJobRow(completedJob),
      ...(rawActivationToken ? { activationToken: rawActivationToken } : {}),
      migrationsApplied: appliedMigrations.length,
      verifiedTableCount: tableCount,
    };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown provisioning error';
    logger.error(`Provisioning job '${job.id}' failed for school '${school.id}'`, error);

    await dbManager.withControlSchema(async (client) => {
      await client.query(
        `UPDATE provisioning_jobs
         SET status = 'FAILED',
             retry_count = retry_count + 1,
             current_step = CASE
               WHEN retry_count + 1 >= max_retries THEN 'FAILED_NEEDS_CLEANUP'::provisioning_step_enum
               ELSE current_step
             END,
             failure_reason = $2,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [job.id, message]
      );

      await client.query(
        `INSERT INTO control_audit_logs (admin_id, action, target_school_id, details)
         VALUES ($1, 'SCHOOL_PROVISION_FAILED', $2, $3::jsonb)`,
        [actorAdminId ?? null, school.id, JSON.stringify({ jobId: job.id, error: message })]
      );
    });

    throw error;
  }
}

/**
 * Retries a failed provisioning job from its idempotent checkpoint.
 */
export async function retryProvisioningJob(
  jobId: string,
  adminId: string
): Promise<ProvisionExecutionResult> {
  await dbManager.withControlSchema(async (client) => {
    const res = await client.query<{ id: string; status: ProvisioningJobStatus }>(
      `SELECT id, status FROM provisioning_jobs WHERE id = $1 LIMIT 1`,
      [jobId]
    );
    const job = res.rows[0] ?? null;
    if (!job) {
      throw createProvisioningError(404, 'PROVISIONING_JOB_NOT_FOUND', `Provisioning job '${jobId}' not found.`);
    }
    if (job.status !== 'FAILED') {
      throw createProvisioningError(
        400,
        'JOB_NOT_RETRYABLE',
        `Only FAILED provisioning jobs can be retried (current status: ${job.status}).`
      );
    }

    await client.query(
      `UPDATE provisioning_jobs
       SET status = 'QUEUED',
           failure_reason = NULL,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [jobId]
    );
  });

  return executeProvisioningJob(jobId, adminId);
}

/**
 * Lists provisioning jobs from `control.provisioning_jobs`, optionally filtered by school or status.
 */
export async function listProvisioningJobs(filters?: {
  schoolId?: string;
  status?: ProvisioningJobStatus;
}): Promise<ProvisioningJobSummary[]> {
  return dbManager.withControlSchema(async (client) => {
    const res = await client.query<ProvisioningJobRow>(
      `SELECT id, school_id, server_id, target_schema_name, status, current_step,
              retry_count, max_retries, step_payload, failure_reason,
              started_at, completed_at, created_at
       FROM provisioning_jobs
       WHERE ($1::varchar IS NULL OR school_id = $1)
         AND ($2::text IS NULL OR status::text = $2)
       ORDER BY created_at DESC`,
      [filters?.schoolId ?? null, filters?.status ?? null]
    );
    return res.rows.map(mapJobRow);
  });
}

/**
 * Cleans up an unactivated failed provisioning job by dropping its partial schema
 * and marking the job `ROLLED_BACK`.
 */
export async function rollbackFailedProvisioning(
  jobId: string,
  adminId: string
): Promise<ProvisioningJobSummary> {
  return dbManager.withControlSchema(async (client) => {
    const res = await client.query<ProvisioningJobRow & { school_status: SchoolStatus }>(
      `SELECT pj.id, pj.school_id, pj.server_id, pj.target_schema_name, pj.status, pj.current_step,
              pj.retry_count, pj.max_retries, pj.step_payload, pj.failure_reason,
              pj.started_at, pj.completed_at, pj.created_at, s.status AS school_status
       FROM provisioning_jobs pj
       JOIN schools s ON s.id = pj.school_id
       WHERE pj.id = $1
       LIMIT 1`,
      [jobId]
    );

    const row = res.rows[0] ?? null;
    if (!row) {
      throw createProvisioningError(404, 'PROVISIONING_JOB_NOT_FOUND', `Provisioning job '${jobId}' not found.`);
    }

    if (row.school_status === 'ACTIVE') {
      throw createProvisioningError(
        409,
        'CANNOT_ROLLBACK_ACTIVE_SCHOOL',
        'Cannot rollback an already ACTIVE school tenant.'
      );
    }

    if (row.status !== 'FAILED') {
      throw createProvisioningError(
        400,
        'JOB_NOT_ROLLBACKABLE',
        `Only FAILED provisioning jobs can be rolled back (current status: ${row.status}).`
      );
    }

    const schemaName = dbManager.getSchoolSchemaName(row.school_id);
    await client.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);

    const updatedJobRes = await client.query<ProvisioningJobRow>(
      `UPDATE provisioning_jobs
       SET status = 'ROLLED_BACK',
           completed_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING id, school_id, server_id, target_schema_name, status, current_step,
                 retry_count, max_retries, step_payload, failure_reason,
                 started_at, completed_at, created_at`,
      [jobId]
    );

    await client.query(
      `UPDATE schools
       SET status = 'ARCHIVED',
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [row.school_id]
    );

    await client.query(
      `INSERT INTO control_audit_logs (admin_id, action, target_school_id, details)
       VALUES ($1, 'SCHOOL_PROVISION_ROLLED_BACK', $2, $3::jsonb)`,
      [adminId, row.school_id, JSON.stringify({ jobId, droppedSchema: schemaName })]
    );

    return mapJobRow(updatedJobRes.rows[0]);
  });
}

