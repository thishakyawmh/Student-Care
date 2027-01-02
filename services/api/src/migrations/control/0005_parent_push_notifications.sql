-- ==============================================================================
-- Migration: 0005_parent_push_notifications.sql
-- Purpose: Store registered mobile push tokens and cross-school parent
--          notifications (gate arrival/departure alerts and school notices).
-- ==============================================================================

CREATE TABLE IF NOT EXISTS parent_push_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    parent_identity_id UUID NOT NULL REFERENCES central_parent_identities(id) ON DELETE CASCADE,
    expo_push_token TEXT NOT NULL,
    platform VARCHAR(20),
    device_name VARCHAR(120),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_parent_push_token UNIQUE (parent_identity_id, expo_push_token)
);

CREATE INDEX IF NOT EXISTS idx_parent_push_tokens_active
    ON parent_push_tokens (parent_identity_id)
    WHERE is_active = TRUE;

CREATE TABLE IF NOT EXISTS parent_notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    parent_identity_id UUID NOT NULL REFERENCES central_parent_identities(id) ON DELETE CASCADE,
    school_id VARCHAR(53) NOT NULL,
    school_student_id UUID NOT NULL,
    notification_type VARCHAR(40) NOT NULL
        CHECK (notification_type IN ('GATE_ARRIVAL', 'GATE_DEPARTURE', 'NOTICE', 'SYSTEM')),
    title VARCHAR(255) NOT NULL,
    body TEXT NOT NULL,
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    read_at TIMESTAMPTZ,
    push_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (push_status IN ('PENDING', 'SENT', 'SKIPPED_NO_TOKEN', 'FAILED')),
    push_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_parent_notifications_feed
    ON parent_notifications (parent_identity_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_parent_notifications_unread
    ON parent_notifications (parent_identity_id, is_read)
    WHERE is_read = FALSE;

