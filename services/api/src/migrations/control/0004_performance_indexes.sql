-- ==============================================================================
-- Migration: 0004_performance_indexes.sql
-- Purpose: Add functional and composite indexes on central control tables
--          for fast login, school code resolution, and dashboard queries.
-- ==============================================================================

CREATE INDEX IF NOT EXISTS idx_schools_code_upper
    ON schools (UPPER(code));

CREATE INDEX IF NOT EXISTS idx_schools_id_lower
    ON schools (LOWER(id));

CREATE INDEX IF NOT EXISTS idx_schools_created_desc
    ON schools (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_parent_identities_email_lower
    ON central_parent_identities (LOWER(email));

CREATE INDEX IF NOT EXISTS idx_parent_identities_active
    ON central_parent_identities (is_active)
    WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_parent_assoc_school_active
    ON parent_student_associations (school_id, is_active)
    WHERE is_active = TRUE;

