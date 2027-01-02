-- 0007_student_basic_details.sql
-- Adds extended Basic Information columns to students table

ALTER TABLE students
    ADD COLUMN IF NOT EXISTS admission_date DATE,
    ADD COLUMN IF NOT EXISTS medium_of_instruction TEXT,
    ADD COLUMN IF NOT EXISTS calling_name TEXT,
    ADD COLUMN IF NOT EXISTS birth_cert_no TEXT,
    ADD COLUMN IF NOT EXISTS nationality TEXT,
    ADD COLUMN IF NOT EXISTS religion TEXT,
    ADD COLUMN IF NOT EXISTS district TEXT,
    ADD COLUMN IF NOT EXISTS temporary_address TEXT;
