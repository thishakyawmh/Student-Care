-- 0004_grading_assessments.sql
-- Assessments, decimal marks, and report card grading

CREATE TABLE IF NOT EXISTS assessments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    academic_year_id UUID NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
    grade_id UUID NOT NULL REFERENCES grades(id) ON DELETE RESTRICT,
    title TEXT NOT NULL,
    term TEXT NOT NULL CHECK (term IN ('Term 1', 'Term 2', 'Term 3')),
    subject TEXT NOT NULL,
    max_marks NUMERIC(5,2) NOT NULL DEFAULT 100.00,
    published BOOLEAN NOT NULL DEFAULT FALSE,
    published_at TIMESTAMPTZ,
    created_by UUID REFERENCES staff(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS assessment_marks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    assessment_id UUID NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
    student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    marks NUMERIC(5,2) NOT NULL,
    grade_letter TEXT CHECK (grade_letter IN ('A', 'B', 'C', 'S', 'F')),
    remarks TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (assessment_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_assessments_term_grade ON assessments(term, grade_id);
CREATE INDEX IF NOT EXISTS idx_assessment_marks_student ON assessment_marks(student_id);
