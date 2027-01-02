-- =====================================================================
-- Student Care — Tenant Schema Migration 0005
-- Scope: School notices, priority targeting, delivery tracking,
--        and in-app/push notification logs.
-- Depends on: 0001 (staff), 0001b (grades, class_streams), 0002 (students, guardians)
-- Compatible with PostgreSQL 17+ / Supabase Transaction Pooler.
-- =====================================================================

-- Enums
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE t.typname = 'notice_priority_enum' AND n.nspname = current_schema()
    ) THEN
        CREATE TYPE notice_priority_enum AS ENUM ('LOW', 'NORMAL', 'HIGH', 'URGENT');
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE t.typname = 'notice_target_type_enum' AND n.nspname = current_schema()
    ) THEN
        CREATE TYPE notice_target_type_enum AS ENUM (
            'ALL',
            'GRADE',
            'CLASS_STREAM',
            'STUDENT',
            'STAFF'
        );
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE t.typname = 'notice_status_enum' AND n.nspname = current_schema()
    ) THEN
        CREATE TYPE notice_status_enum AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE t.typname = 'recipient_type_enum' AND n.nspname = current_schema()
    ) THEN
        CREATE TYPE recipient_type_enum AS ENUM ('PARENT', 'STAFF', 'STUDENT');
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE t.typname = 'delivery_channel_enum' AND n.nspname = current_schema()
    ) THEN
        CREATE TYPE delivery_channel_enum AS ENUM ('PUSH', 'IN_APP', 'EMAIL', 'SMS');
    END IF;
END $$;

-- 1. School Notices
CREATE TABLE IF NOT EXISTS notices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title VARCHAR(255) NOT NULL,
    body TEXT NOT NULL,
    priority notice_priority_enum NOT NULL DEFAULT 'NORMAL',
    target_type notice_target_type_enum NOT NULL DEFAULT 'ALL',
    target_grade_id UUID REFERENCES grades(id) ON DELETE SET NULL,
    target_class_stream_id UUID REFERENCES class_streams(id) ON DELETE SET NULL,
    target_student_id UUID REFERENCES students(id) ON DELETE SET NULL,
    published_by_staff_id UUID REFERENCES staff(id) ON DELETE SET NULL,
    status notice_status_enum NOT NULL DEFAULT 'DRAFT',
    published_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_notices_target_valid CHECK (
        (target_type = 'ALL' AND target_grade_id IS NULL AND target_class_stream_id IS NULL AND target_student_id IS NULL)
        OR (target_type = 'GRADE' AND target_grade_id IS NOT NULL)
        OR (target_type = 'CLASS_STREAM' AND target_class_stream_id IS NOT NULL)
        OR (target_type = 'STUDENT' AND target_student_id IS NOT NULL)
        OR (target_type = 'STAFF')
    )
);

CREATE INDEX IF NOT EXISTS idx_notices_status ON notices(status);
CREATE INDEX IF NOT EXISTS idx_notices_priority ON notices(priority);
CREATE INDEX IF NOT EXISTS idx_notices_published_at ON notices(published_at);
CREATE INDEX IF NOT EXISTS idx_notices_target_grade ON notices(target_grade_id);
CREATE INDEX IF NOT EXISTS idx_notices_target_class ON notices(target_class_stream_id);
CREATE INDEX IF NOT EXISTS idx_notices_target_student ON notices(target_student_id);

-- 2. Notice Deliveries (per-recipient tracking)
CREATE TABLE IF NOT EXISTS notice_deliveries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    notice_id UUID NOT NULL REFERENCES notices(id) ON DELETE CASCADE,
    recipient_type recipient_type_enum NOT NULL,
    recipient_id UUID NOT NULL, -- guardian_id / staff_id / student_id
    channel delivery_channel_enum NOT NULL DEFAULT 'IN_APP',
    delivered_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    read_at TIMESTAMPTZ,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    delivery_status VARCHAR(20) NOT NULL DEFAULT 'DELIVERED'
        CHECK (delivery_status IN ('PENDING', 'DELIVERED', 'FAILED', 'READ')),
    failure_reason TEXT,
    CONSTRAINT uq_notice_deliveries_unique
        UNIQUE (notice_id, recipient_type, recipient_id, channel)
);

CREATE INDEX IF NOT EXISTS idx_notice_deliveries_notice ON notice_deliveries(notice_id);
CREATE INDEX IF NOT EXISTS idx_notice_deliveries_recipient ON notice_deliveries(recipient_type, recipient_id);
CREATE INDEX IF NOT EXISTS idx_notice_deliveries_unread ON notice_deliveries(is_read) WHERE is_read = FALSE;

-- 3. Notice Attachments (optional)
CREATE TABLE IF NOT EXISTS notice_attachments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    notice_id UUID NOT NULL REFERENCES notices(id) ON DELETE CASCADE,
    file_name VARCHAR(255) NOT NULL,
    file_url VARCHAR(500) NOT NULL,
    file_type VARCHAR(100),
    file_size_bytes BIGINT,
    uploaded_by_staff_id UUID REFERENCES staff(id) ON DELETE SET NULL,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_notice_attachments_notice ON notice_attachments(notice_id);

-- 4. Push Notification Queue (for parent mobile push delivery)
CREATE TABLE IF NOT EXISTS push_notification_queue (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    notice_id UUID REFERENCES notices(id) ON DELETE CASCADE,
    recipient_type recipient_type_enum NOT NULL,
    recipient_id UUID NOT NULL,
    device_token TEXT,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'SENT', 'FAILED')),
    attempts INT NOT NULL DEFAULT 0,
    last_attempt_at TIMESTAMPTZ,
    sent_at TIMESTAMPTZ,
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_push_queue_status ON push_notification_queue(status) WHERE status = 'PENDING';
CREATE INDEX IF NOT EXISTS idx_push_queue_notice ON push_notification_queue(notice_id);