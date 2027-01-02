-- 0002_students_guardians.sql
-- Students, guardians (with encrypted/hashed NIC), and student-guardian links

CREATE TABLE IF NOT EXISTS students (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admission_no TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    gender TEXT CHECK (gender IN ('MALE', 'FEMALE')),
    dob DATE,
    class_stream_id UUID REFERENCES class_streams(id) ON DELETE SET NULL,
    roll_no TEXT,
    address TEXT,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (
        status IN ('ACTIVE', 'TRANSFERRED', 'SUSPENDED')
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS guardians (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    nic_encrypted TEXT,
    nic_hash TEXT UNIQUE,
    address TEXT,
    app_linked BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS student_guardians (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    guardian_id UUID NOT NULL REFERENCES guardians(id) ON DELETE CASCADE,
    relation TEXT NOT NULL,
    is_primary BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (student_id, guardian_id)
);

CREATE INDEX IF NOT EXISTS idx_students_class_stream ON students(class_stream_id);
CREATE INDEX IF NOT EXISTS idx_students_status ON students(status);
CREATE INDEX IF NOT EXISTS idx_guardians_phone ON guardians(phone);
