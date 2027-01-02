-- =====================================================================
-- Student Care — Tenant Schema Migration 0003
-- Scope: Biometric gate devices, raw scan ingestion, daily attendance,
--        manual corrections audit, anomaly tracking, and attendance settings.
-- Depends on: 0001 (staff), 0002 (students)
-- Compatible with PostgreSQL 17+ / Supabase Transaction Pooler.
-- =====================================================================

-- Enums
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE t.typname = 'scan_direction_enum' AND n.nspname = current_schema()
    ) THEN
        CREATE TYPE scan_direction_enum AS ENUM ('IN', 'OUT');
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE t.typname = 'attendance_status_enum' AND n.nspname = current_schema()
    ) THEN
        CREATE TYPE attendance_status_enum AS ENUM (
            'PRESENT', 'ABSENT', 'LATE', 'EXCUSED', 'HALF_DAY'
        );
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE t.typname = 'attendance_source_enum' AND n.nspname = current_schema()
    ) THEN
        CREATE TYPE attendance_source_enum AS ENUM (
            'BIOMETRIC', 'ROLL_CALL', 'MANUAL_CORRECTION', 'AUTO_ABSENT'
        );
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE t.typname = 'anomaly_type_enum' AND n.nspname = current_schema()
    ) THEN
        CREATE TYPE anomaly_type_enum AS ENUM (
            'DUPLICATE_SCAN',
            'UNKNOWN_FINGERPRINT',
            'OUTSIDE_WINDOW',
            'UNPAIRED_OUT',
            'UNPAIRED_IN',
            'DEVICE_CLOCK_DRIFT'
        );
    END IF;
END $$;

-- 1. Biometric Devices Registry
CREATE TABLE IF NOT EXISTS biometric_devices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_code VARCHAR(50) NOT NULL UNIQUE,
    device_name VARCHAR(150) NOT NULL,
    location_label VARCHAR(150) NOT NULL, -- e.g. "Block A Main Entrance"
    block_id VARCHAR(50),
    secret_hash VARCHAR(255) NOT NULL, -- hashed device secret for auth
    firmware_version VARCHAR(50),
    ip_address INET,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    last_seen_at TIMESTAMPTZ,
    last_synced_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_biometric_devices_active ON biometric_devices(is_active);
CREATE INDEX IF NOT EXISTS idx_biometric_devices_block ON biometric_devices(block_id);

-- 2. Raw Gate Scans (idempotent ingestion)
CREATE TABLE IF NOT EXISTS raw_gate_scans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_id UUID NOT NULL REFERENCES biometric_devices(id) ON DELETE RESTRICT,
    student_id UUID REFERENCES students(id) ON DELETE SET NULL,
    fingerprint_template_id VARCHAR(100),
    scan_direction scan_direction_enum NOT NULL,
    scanned_at TIMESTAMPTZ NOT NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    device_sequence_no BIGINT, -- monotonic sequence from device for dedupe
    is_duplicate BOOLEAN NOT NULL DEFAULT FALSE,
    is_processed BOOLEAN NOT NULL DEFAULT FALSE,
    anomaly_flag anomaly_type_enum,
    raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_raw_gate_scans_device_seq
        UNIQUE (device_id, device_sequence_no),
    CONSTRAINT chk_raw_gate_scans_student_or_template
        CHECK (student_id IS NOT NULL OR fingerprint_template_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_raw_gate_scans_student_date
    ON raw_gate_scans(student_id, scanned_at);
CREATE INDEX IF NOT EXISTS idx_raw_gate_scans_device_time
    ON raw_gate_scans(device_id, scanned_at);
CREATE INDEX IF NOT EXISTS idx_raw_gate_scans_unprocessed
    ON raw_gate_scans(is_processed) WHERE is_processed = FALSE;
CREATE INDEX IF NOT EXISTS idx_raw_gate_scans_anomaly
    ON raw_gate_scans(anomaly_flag) WHERE anomaly_flag IS NOT NULL;

-- 3. Daily Attendance Summary
CREATE TABLE IF NOT EXISTS daily_attendance (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    attendance_date DATE NOT NULL,
    status attendance_status_enum NOT NULL DEFAULT 'ABSENT',
    source attendance_source_enum NOT NULL DEFAULT 'BIOMETRIC',
    first_in_at TIMESTAMPTZ,
    last_out_at TIMESTAMPTZ,
    total_minutes_present INT NOT NULL DEFAULT 0,
    late_minutes INT NOT NULL DEFAULT 0,
    is_auto_absent BOOLEAN NOT NULL DEFAULT FALSE,
    marked_by_staff_id UUID REFERENCES staff(id) ON DELETE SET NULL,
    remarks TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_daily_attendance_student_date
        UNIQUE (student_id, attendance_date)
);

CREATE INDEX IF NOT EXISTS idx_daily_attendance_date ON daily_attendance(attendance_date);
CREATE INDEX IF NOT EXISTS idx_daily_attendance_student ON daily_attendance(student_id);
CREATE INDEX IF NOT EXISTS idx_daily_attendance_status ON daily_attendance(status);

-- 4. Attendance Corrections Audit Log
CREATE TABLE IF NOT EXISTS attendance_corrections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    attendance_id UUID NOT NULL REFERENCES daily_attendance(id) ON DELETE CASCADE,
    corrected_by_staff_id UUID NOT NULL REFERENCES staff(id) ON DELETE RESTRICT,
    previous_status attendance_status_enum NOT NULL,
    new_status attendance_status_enum NOT NULL,
    previous_remarks TEXT,
    new_remarks TEXT,
    reason TEXT NOT NULL,
    corrected_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_attendance_corrections_attendance
    ON attendance_corrections(attendance_id);
CREATE INDEX IF NOT EXISTS idx_attendance_corrections_date
    ON attendance_corrections(corrected_at);

-- 5. Attendance Anomalies (device/sync issues for admin review)
CREATE TABLE IF NOT EXISTS attendance_anomalies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    raw_scan_id UUID REFERENCES raw_gate_scans(id) ON DELETE CASCADE,
    student_id UUID REFERENCES students(id) ON DELETE SET NULL,
    anomaly_type anomaly_type_enum NOT NULL,
    details TEXT,
    is_resolved BOOLEAN NOT NULL DEFAULT FALSE,
    resolved_by_staff_id UUID REFERENCES staff(id) ON DELETE SET NULL,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_attendance_anomalies_unresolved
    ON attendance_anomalies(is_resolved) WHERE is_resolved = FALSE;
CREATE INDEX IF NOT EXISTS idx_attendance_anomalies_student
    ON attendance_anomalies(student_id);

-- 6. School Attendance Policy / Window Settings
CREATE TABLE IF NOT EXISTS attendance_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    school_day_start TIME NOT NULL DEFAULT '07:30:00',
    school_day_end TIME NOT NULL DEFAULT '13:30:00',
    late_threshold_minutes INT NOT NULL DEFAULT 15,
    auto_absent_cutoff_time TIME NOT NULL DEFAULT '10:00:00',
    attendance_window_start TIME NOT NULL DEFAULT '06:30:00',
    attendance_window_end TIME NOT NULL DEFAULT '15:00:00',
    updated_by_staff_id UUID REFERENCES staff(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Ensure singleton row (only one settings row allowed)
CREATE UNIQUE INDEX IF NOT EXISTS uq_attendance_settings_singleton
    ON attendance_settings ((TRUE));-- =====================================================================
-- Student Care — Tenant Schema Migration 0003
-- Scope: Biometric gate devices, raw scan ingestion, daily attendance,
--        manual corrections audit, anomaly tracking, and attendance settings.
-- Depends on: 0001 (staff), 0002 (students)
-- Compatible with PostgreSQL 17+ / Supabase Transaction Pooler.
-- =====================================================================

-- Enums
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE t.typname = 'scan_direction_enum' AND n.nspname = current_schema()
    ) THEN
        CREATE TYPE scan_direction_enum AS ENUM ('IN', 'OUT');
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE t.typname = 'attendance_status_enum' AND n.nspname = current_schema()
    ) THEN
        CREATE TYPE attendance_status_enum AS ENUM (
            'PRESENT', 'ABSENT', 'LATE', 'EXCUSED', 'HALF_DAY'
        );
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE t.typname = 'attendance_source_enum' AND n.nspname = current_schema()
    ) THEN
        CREATE TYPE attendance_source_enum AS ENUM (
            'BIOMETRIC', 'ROLL_CALL', 'MANUAL_CORRECTION', 'AUTO_ABSENT'
        );
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE t.typname = 'anomaly_type_enum' AND n.nspname = current_schema()
    ) THEN
        CREATE TYPE anomaly_type_enum AS ENUM (
            'DUPLICATE_SCAN',
            'UNKNOWN_FINGERPRINT',
            'OUTSIDE_WINDOW',
            'UNPAIRED_OUT',
            'UNPAIRED_IN',
            'DEVICE_CLOCK_DRIFT'
        );
    END IF;
END $$;

-- 1. Biometric Devices Registry
CREATE TABLE IF NOT EXISTS biometric_devices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_code VARCHAR(50) NOT NULL UNIQUE,
    device_name VARCHAR(150) NOT NULL,
    location_label VARCHAR(150) NOT NULL, -- e.g. "Block A Main Entrance"
    block_id VARCHAR(50),
    secret_hash VARCHAR(255) NOT NULL, -- hashed device secret for auth
    firmware_version VARCHAR(50),
    ip_address INET,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    last_seen_at TIMESTAMPTZ,
    last_synced_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_biometric_devices_active ON biometric_devices(is_active);
CREATE INDEX IF NOT EXISTS idx_biometric_devices_block ON biometric_devices(block_id);

-- 2. Raw Gate Scans (idempotent ingestion)
CREATE TABLE IF NOT EXISTS raw_gate_scans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_id UUID NOT NULL REFERENCES biometric_devices(id) ON DELETE RESTRICT,
    student_id UUID REFERENCES students(id) ON DELETE SET NULL,
    fingerprint_template_id VARCHAR(100),
    scan_direction scan_direction_enum NOT NULL,
    scanned_at TIMESTAMPTZ NOT NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    device_sequence_no BIGINT, -- monotonic sequence from device for dedupe
    is_duplicate BOOLEAN NOT NULL DEFAULT FALSE,
    is_processed BOOLEAN NOT NULL DEFAULT FALSE,
    anomaly_flag anomaly_type_enum,
    raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_raw_gate_scans_device_seq
        UNIQUE (device_id, device_sequence_no),
    CONSTRAINT chk_raw_gate_scans_student_or_template
        CHECK (student_id IS NOT NULL OR fingerprint_template_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_raw_gate_scans_student_date
    ON raw_gate_scans(student_id, scanned_at);
CREATE INDEX IF NOT EXISTS idx_raw_gate_scans_device_time
    ON raw_gate_scans(device_id, scanned_at);
CREATE INDEX IF NOT EXISTS idx_raw_gate_scans_unprocessed
    ON raw_gate_scans(is_processed) WHERE is_processed = FALSE;
CREATE INDEX IF NOT EXISTS idx_raw_gate_scans_anomaly
    ON raw_gate_scans(anomaly_flag) WHERE anomaly_flag IS NOT NULL;

-- 3. Daily Attendance Summary
CREATE TABLE IF NOT EXISTS daily_attendance (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    attendance_date DATE NOT NULL,
    status attendance_status_enum NOT NULL DEFAULT 'ABSENT',
    source attendance_source_enum NOT NULL DEFAULT 'BIOMETRIC',
    first_in_at TIMESTAMPTZ,
    last_out_at TIMESTAMPTZ,
    total_minutes_present INT NOT NULL DEFAULT 0,
    late_minutes INT NOT NULL DEFAULT 0,
    is_auto_absent BOOLEAN NOT NULL DEFAULT FALSE,
    marked_by_staff_id UUID REFERENCES staff(id) ON DELETE SET NULL,
    remarks TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_daily_attendance_student_date
        UNIQUE (student_id, attendance_date)
);

CREATE INDEX IF NOT EXISTS idx_daily_attendance_date ON daily_attendance(attendance_date);
CREATE INDEX IF NOT EXISTS idx_daily_attendance_student ON daily_attendance(student_id);
CREATE INDEX IF NOT EXISTS idx_daily_attendance_status ON daily_attendance(status);

-- 4. Attendance Corrections Audit Log
CREATE TABLE IF NOT EXISTS attendance_corrections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    attendance_id UUID NOT NULL REFERENCES daily_attendance(id) ON DELETE CASCADE,
    corrected_by_staff_id UUID NOT NULL REFERENCES staff(id) ON DELETE RESTRICT,
    previous_status attendance_status_enum NOT NULL,
    new_status attendance_status_enum NOT NULL,
    previous_remarks TEXT,
    new_remarks TEXT,
    reason TEXT NOT NULL,
    corrected_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_attendance_corrections_attendance
    ON attendance_corrections(attendance_id);
CREATE INDEX IF NOT EXISTS idx_attendance_corrections_date
    ON attendance_corrections(corrected_at);

-- 5. Attendance Anomalies (device/sync issues for admin review)
CREATE TABLE IF NOT EXISTS attendance_anomalies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    raw_scan_id UUID REFERENCES raw_gate_scans(id) ON DELETE CASCADE,
    student_id UUID REFERENCES students(id) ON DELETE SET NULL,
    anomaly_type anomaly_type_enum NOT NULL,
    details TEXT,
    is_resolved BOOLEAN NOT NULL DEFAULT FALSE,
    resolved_by_staff_id UUID REFERENCES staff(id) ON DELETE SET NULL,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_attendance_anomalies_unresolved
    ON attendance_anomalies(is_resolved) WHERE is_resolved = FALSE;
CREATE INDEX IF NOT EXISTS idx_attendance_anomalies_student
    ON attendance_anomalies(student_id);

-- 6. School Attendance Policy / Window Settings
CREATE TABLE IF NOT EXISTS attendance_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    school_day_start TIME NOT NULL DEFAULT '07:30:00',
    school_day_end TIME NOT NULL DEFAULT '13:30:00',
    late_threshold_minutes INT NOT NULL DEFAULT 15,
    auto_absent_cutoff_time TIME NOT NULL DEFAULT '10:00:00',
    attendance_window_start TIME NOT NULL DEFAULT '06:30:00',
    attendance_window_end TIME NOT NULL DEFAULT '15:00:00',
    updated_by_staff_id UUID REFERENCES staff(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Ensure singleton row (only one settings row allowed)
CREATE UNIQUE INDEX IF NOT EXISTS uq_attendance_settings_singleton
    ON attendance_settings ((TRUE));