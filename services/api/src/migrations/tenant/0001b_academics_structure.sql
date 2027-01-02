-- 0001b_academics_structure.sql
-- Academic years, divisions, grades, class streams, and teacher assignments

CREATE TABLE IF NOT EXISTS academic_years (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    year_label TEXT NOT NULL UNIQUE,
    is_current BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS divisions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE CHECK (
        name IN ('PRIMARY', 'SECONDARY', 'TERTIARY')
    )
);

CREATE TABLE IF NOT EXISTS grades (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    division_id UUID NOT NULL REFERENCES divisions(id) ON DELETE RESTRICT,
    level INT NOT NULL UNIQUE,
    name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS class_streams (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    academic_year_id UUID NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
    grade_id UUID NOT NULL REFERENCES grades(id) ON DELETE RESTRICT,
    section TEXT NOT NULL,
    room TEXT,
    class_teacher_id UUID REFERENCES staff(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (
        status IN ('ACTIVE', 'INACTIVE')
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (academic_year_id, grade_id, section)
);

CREATE TABLE IF NOT EXISTS staff_class_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    staff_id UUID NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
    class_stream_id UUID NOT NULL REFERENCES class_streams(id) ON DELETE CASCADE,
    subject_name TEXT,
    UNIQUE (staff_id, class_stream_id, subject_name)
);

CREATE INDEX IF NOT EXISTS idx_class_streams_grade ON class_streams(grade_id);
CREATE INDEX IF NOT EXISTS idx_class_streams_teacher ON class_streams(class_teacher_id);
