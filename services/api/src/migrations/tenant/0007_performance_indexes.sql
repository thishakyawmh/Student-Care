-- ==============================================================================
-- Migration: 0007_performance_indexes.sql
-- Purpose: Add composite and functional indexes on tenant tables for fast
--          student directory sorting, guardian lookups, and attendance/grade stats.
-- ==============================================================================

CREATE INDEX IF NOT EXISTS idx_students_status_name
    ON students (status, name);

CREATE INDEX IF NOT EXISTS idx_students_admission_upper
    ON students (UPPER(admission_no));

CREATE INDEX IF NOT EXISTS idx_student_guardians_primary_lookup
    ON student_guardians (student_id, is_primary DESC);

CREATE INDEX IF NOT EXISTS idx_guardians_name
    ON guardians (name);

CREATE INDEX IF NOT EXISTS idx_daily_attendance_date_status
    ON daily_attendance (attendance_date, status);

CREATE INDEX IF NOT EXISTS idx_assessments_created_desc
    ON assessments (created_at DESC);
