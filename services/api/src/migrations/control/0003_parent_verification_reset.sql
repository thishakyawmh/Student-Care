-- ============================================================================
-- Student Care — Central Control Schema Migration 0003
-- Scope: Parent first/last name fields and hashed 6-digit verification codes
--        for parent email verification and password reset flows.
-- ============================================================================

ALTER TABLE central_parent_identities
    ADD COLUMN IF NOT EXISTS first_name VARCHAR(120),
    ADD COLUMN IF NOT EXISTS last_name VARCHAR(120);

CREATE TABLE IF NOT EXISTS parent_verification_codes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    parent_identity_id UUID NOT NULL REFERENCES central_parent_identities(id) ON DELETE CASCADE,
    purpose VARCHAR(30) NOT NULL CHECK (purpose IN ('EMAIL_VERIFY', 'PASSWORD_RESET')),
    code_hash VARCHAR(128) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_parent_verification_lookup
    ON parent_verification_codes(parent_identity_id, purpose, created_at DESC);

