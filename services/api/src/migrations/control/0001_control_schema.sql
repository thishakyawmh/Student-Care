-- ============================================================================
-- Student Care — Central Control Schema Migration 0001
-- Scope: Database servers registry, master school directory, provisioning jobs,
--        and tenant migration history inside the `control` schema.
-- Compatible with PostgreSQL 17+ / Supabase Transaction Pooler (no PII stored).
-- ============================================================================

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE t.typname = 'school_status_enum'
          AND n.nspname = current_schema()
    ) THEN
        CREATE TYPE school_status_enum AS ENUM (
            'PENDING_PROVISION',
            'ACTIVE',
            'SUSPENDED',
            'MAINTENANCE',
            'ARCHIVED'
        );
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE t.typname = 'provisioning_step_enum'
          AND n.nspname = current_schema()
    ) THEN
        CREATE TYPE provisioning_step_enum AS ENUM (
            'JOB_INITIALIZED',
            'SCHEMA_CREATION',
            'SCHEMA_MIGRATION',
            'DEFAULT_DATA_SEEDING',
            'INTEGRITY_VERIFICATION',
            'TENANT_ACTIVATION',
            'FAILED_NEEDS_CLEANUP'
        );
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE t.typname = 'job_status_enum'
          AND n.nspname = current_schema()
    ) THEN
        CREATE TYPE job_status_enum AS ENUM (
            'QUEUED',
            'IN_PROGRESS',
            'COMPLETED',
            'FAILED',
            'ROLLED_BACK'
        );
    END IF;
END $$;

-- 1. Database Servers Registry (cluster routing & tenant capacity metadata)
CREATE TABLE IF NOT EXISTS database_servers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    server_code VARCHAR(50) NOT NULL UNIQUE,
    host VARCHAR(255) NOT NULL,
    port INT NOT NULL DEFAULT 6543,
    database_name VARCHAR(100) NOT NULL DEFAULT 'postgres',
    ssl_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    max_tenant_limit INT NOT NULL DEFAULT 500,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 2. Master School Registry (one isolated PostgreSQL schema per school)
CREATE TABLE IF NOT EXISTS schools (
    id VARCHAR(53) PRIMARY KEY,
    code VARCHAR(20) NOT NULL UNIQUE,
    name VARCHAR(255) NOT NULL,
    legal_entity_name VARCHAR(255),
    logo_url VARCHAR(500),
    address TEXT,
    province VARCHAR(100),
    district VARCHAR(100),
    contact_email VARCHAR(255) NOT NULL,
    contact_phone VARCHAR(50) NOT NULL,
    timezone VARCHAR(50) NOT NULL DEFAULT 'Asia/Colombo',
    status school_status_enum NOT NULL DEFAULT 'PENDING_PROVISION',
    server_id UUID REFERENCES database_servers(id) ON DELETE RESTRICT,
    schema_name VARCHAR(63) NOT NULL UNIQUE,
    provisioned_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_school_id_format
        CHECK (id ~ '^[a-z0-9_]{3,53}$'),
    CONSTRAINT chk_school_schema_name_format
        CHECK (schema_name ~ '^sc_school_[a-z0-9_]{3,53}$' AND length(schema_name) <= 63)
);

CREATE INDEX IF NOT EXISTS idx_schools_status ON schools(status);
CREATE INDEX IF NOT EXISTS idx_schools_province ON schools(province);
CREATE INDEX IF NOT EXISTS idx_schools_server ON schools(server_id);

-- 3. Provisioning Jobs & Idempotent State Machine Tracking
CREATE TABLE IF NOT EXISTS provisioning_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    school_id VARCHAR(53) NOT NULL REFERENCES schools(id) ON DELETE RESTRICT,
    server_id UUID REFERENCES database_servers(id) ON DELETE RESTRICT,
    target_schema_name VARCHAR(63) NOT NULL,
    status job_status_enum NOT NULL DEFAULT 'QUEUED',
    current_step provisioning_step_enum NOT NULL DEFAULT 'JOB_INITIALIZED',
    retry_count INT NOT NULL DEFAULT 0,
    max_retries INT NOT NULL DEFAULT 3,
    step_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    failure_reason TEXT,
    created_by_admin VARCHAR(100) NOT NULL,
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_provisioning_jobs_school ON provisioning_jobs(school_id);
CREATE INDEX IF NOT EXISTS idx_provisioning_jobs_status ON provisioning_jobs(status);

-- 4. Central Tenant Migration Version Audit Log
CREATE TABLE IF NOT EXISTS tenant_migration_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    school_id VARCHAR(53) NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    migration_version VARCHAR(50) NOT NULL,
    migration_name VARCHAR(255) NOT NULL,
    execution_time_ms INT NOT NULL DEFAULT 0,
    success BOOLEAN NOT NULL DEFAULT TRUE,
    error_message TEXT,
    executed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (school_id, migration_version)
);

CREATE INDEX IF NOT EXISTS idx_tenant_migration_logs_school ON tenant_migration_logs(school_id);

