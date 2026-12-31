-- ============================================================================
-- Student Care — Central Control Schema Migration 0002
-- Scope: Platform administrators & RBAC, central parent identities,
--        cross-school parent-student links, refresh tokens, audit logs,
--        and platform-wide settings inside the `control` schema.
-- ============================================================================

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE t.typname = 'parent_auth_provider_enum'
          AND n.nspname = current_schema()
    ) THEN
        CREATE TYPE parent_auth_provider_enum AS ENUM (
            'LOCAL',
            'GOOGLE'
        );
    END IF;
END $$;

-- 1. Central Parent Identity Registry (supports multi-school guardianship)
CREATE TABLE IF NOT EXISTS central_parent_identities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    full_name VARCHAR(255),
    email VARCHAR(255) NOT NULL UNIQUE,
    phone_number VARCHAR(30) UNIQUE,
    auth_provider parent_auth_provider_enum NOT NULL DEFAULT 'LOCAL',
    google_subject_id VARCHAR(255) UNIQUE,
    password_hash VARCHAR(255),
    is_email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 2. Explicit Child-Level Associations Across Isolated School Schemas
CREATE TABLE IF NOT EXISTS parent_student_associations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    parent_identity_id UUID NOT NULL REFERENCES central_parent_identities(id) ON DELETE CASCADE,
    school_id VARCHAR(53) NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    school_student_id UUID NOT NULL,
    school_guardian_id UUID NOT NULL,
    relationship_type VARCHAR(50) NOT NULL,
    linked_via VARCHAR(30) NOT NULL DEFAULT 'SELF_VERIFICATION',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    verified_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (parent_identity_id, school_id, school_student_id)
);

CREATE INDEX IF NOT EXISTS idx_parent_student_parent
    ON parent_student_associations(parent_identity_id);
CREATE INDEX IF NOT EXISTS idx_parent_student_school
    ON parent_student_associations(school_id);
CREATE INDEX IF NOT EXISTS idx_parent_student_lookup
    ON parent_student_associations(parent_identity_id, school_id, school_student_id);

-- 3. Parent-Child Link / Unlink Security Audit Trail
CREATE TABLE IF NOT EXISTS parent_link_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    parent_identity_id UUID NOT NULL REFERENCES central_parent_identities(id) ON DELETE CASCADE,
    school_id VARCHAR(53) NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    school_student_id UUID NOT NULL,
    school_guardian_id UUID NOT NULL,
    action VARCHAR(30) NOT NULL,
    performed_by_type VARCHAR(30) NOT NULL,
    performed_by_id VARCHAR(100) NOT NULL,
    reason TEXT,
    ip_address VARCHAR(45),
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_parent_link_audit_parent
    ON parent_link_audit_logs(parent_identity_id);
CREATE INDEX IF NOT EXISTS idx_parent_link_audit_school
    ON parent_link_audit_logs(school_id);

-- 4. Platform Administrators & RBAC
CREATE TABLE IF NOT EXISTS platform_admins (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) NOT NULL UNIQUE,
    full_name VARCHAR(255) NOT NULL,
    role VARCHAR(50) NOT NULL DEFAULT 'SUPER_ADMIN',
    permissions JSONB NOT NULL DEFAULT '["*"]'::jsonb,
    password_hash VARCHAR(255) NOT NULL,
    mfa_secret VARCHAR(255),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 5. Control Plane Security & Operations Audit Log
CREATE TABLE IF NOT EXISTS control_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id UUID REFERENCES platform_admins(id) ON DELETE SET NULL,
    action VARCHAR(100) NOT NULL,
    target_school_id VARCHAR(53),
    ip_address VARCHAR(45),
    user_agent TEXT,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_control_audit_logs_admin
    ON control_audit_logs(admin_id);
CREATE INDEX IF NOT EXISTS idx_control_audit_logs_created
    ON control_audit_logs(created_at DESC);

-- 6. Central Refresh Token Store (hashed tokens for PLATFORM, SCHOOL, and PARENT realms)
CREATE TABLE IF NOT EXISTS refresh_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    token_hash VARCHAR(128) NOT NULL UNIQUE,
    subject_id VARCHAR(100) NOT NULL,
    realm VARCHAR(20) NOT NULL,
    school_id VARCHAR(53) REFERENCES schools(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_refresh_token_realm CHECK (realm IN ('PLATFORM', 'SCHOOL', 'PARENT'))
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_subject
    ON refresh_tokens(subject_id, realm);

-- 7. Global Platform Configuration Store
CREATE TABLE IF NOT EXISTS platform_settings (
    setting_key VARCHAR(100) PRIMARY KEY,
    setting_value JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by UUID REFERENCES platform_admins(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

