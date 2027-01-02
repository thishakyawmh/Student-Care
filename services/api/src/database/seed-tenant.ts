import { logger } from '../config/logger';
import { dbManager } from './connection-manager';

export interface TenantSeedSummary {
  schoolId: string;
  academicYear: string;
  divisionsSeeded: number;
  gradesSeeded: number;
}

const DEFAULT_GRADES: Array<{ level: number; name: string; division: 'PRIMARY' | 'SECONDARY' | 'TERTIARY' }> = [
  { level: 1, name: 'Grade 1', division: 'PRIMARY' },
  { level: 2, name: 'Grade 2', division: 'PRIMARY' },
  { level: 3, name: 'Grade 3', division: 'PRIMARY' },
  { level: 4, name: 'Grade 4', division: 'PRIMARY' },
  { level: 5, name: 'Grade 5', division: 'PRIMARY' },
  { level: 6, name: 'Grade 6', division: 'SECONDARY' },
  { level: 7, name: 'Grade 7', division: 'SECONDARY' },
  { level: 8, name: 'Grade 8', division: 'SECONDARY' },
  { level: 9, name: 'Grade 9', division: 'SECONDARY' },
  { level: 10, name: 'Grade 10', division: 'SECONDARY' },
  { level: 11, name: 'Grade 11', division: 'SECONDARY' },
  { level: 12, name: 'Grade 12', division: 'TERTIARY' },
  { level: 13, name: 'Grade 13', division: 'TERTIARY' },
];

/**
 * Seeds default academic structure and sample development data into a school's tenant schema.
 */
export async function seedTenantDefaults(schoolId: string): Promise<TenantSeedSummary> {
  return dbManager.withSchoolSchema(schoolId, async (client) => {
    // 1. Default school settings
    await client.query(
      `INSERT INTO school_settings (school_name, school_code, principal_name, email, phone)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (school_code) DO NOTHING`,
      ['Demo School', `SCH-${schoolId.slice(0, 6).toUpperCase()}`, 'Principal', 'info@school.lk', '+94112345678']
    );

    // 2. Current academic year
    const yearLabel = '2026';
    const yearRes = await client.query<{ id: string }>(
      `INSERT INTO academic_years (year_label, is_current)
       VALUES ($1, TRUE)
       ON CONFLICT (year_label) DO UPDATE SET is_current = TRUE
       RETURNING id`,
      [yearLabel]
    );
    const academicYearId = yearRes.rows[0].id;

    // 3. Divisions
    const divisionNames: Array<'PRIMARY' | 'SECONDARY' | 'TERTIARY'> = ['PRIMARY', 'SECONDARY', 'TERTIARY'];
    const divisionIds = new Map<string, string>();
    for (const name of divisionNames) {
      const res = await client.query<{ id: string }>(
        `INSERT INTO divisions (name)
         VALUES ($1)
         ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
         RETURNING id`,
        [name]
      );
      divisionIds.set(name, res.rows[0].id);
    }

    // 4. Grades 1-13
    let firstGradeId: string | null = null;
    for (const g of DEFAULT_GRADES) {
      const divisionId = divisionIds.get(g.division)!;
      const res = await client.query<{ id: string }>(
        `INSERT INTO grades (division_id, level, name)
         VALUES ($1, $2, $3)
         ON CONFLICT (level) DO UPDATE SET name = EXCLUDED.name
         RETURNING id`,
        [divisionId, g.level, g.name]
      );
      if (!firstGradeId) {
        firstGradeId = res.rows[0].id;
      }
    }

    // 5. Sample staff member
    const staffRes = await client.query<{ id: string }>(
      `INSERT INTO staff (name, email, phone, designation, role, status)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      ['Nimali Fernando', 'nimali@school.lk', '+94771112233', 'Senior Teacher', 'Class Teacher', 'ACTIVE']
    );
    const staffId = staffRes.rows[0].id;

    // 6. Sample class stream
    if (firstGradeId) {
      const classRes = await client.query<{ id: string }>(
        `INSERT INTO class_streams (academic_year_id, grade_id, section, room, class_teacher_id, status)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (academic_year_id, grade_id, section) DO UPDATE SET room = EXCLUDED.room
         RETURNING id`,
        [academicYearId, firstGradeId, 'A', 'Room 101', staffId, 'ACTIVE']
      );
      const classStreamId = classRes.rows[0].id;

      // 7. Sample student & guardian
      const studentRes = await client.query<{ id: string }>(
        `INSERT INTO students (admission_no, name, gender, class_stream_id, roll_no, status)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (admission_no) DO UPDATE SET name = EXCLUDED.name
         RETURNING id`,
        ['ADM-2026-001', 'Kasun Silva', 'MALE', classStreamId, '01', 'ACTIVE']
      );
      const studentId = studentRes.rows[0].id;

      const guardianRes = await client.query<{ id: string }>(
        `INSERT INTO guardians (name, phone, address, app_linked)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        ['Sunil Silva', '+94771234567', 'Colombo 07', false]
      );
      const guardianId = guardianRes.rows[0].id;

      await client.query(
        `INSERT INTO student_guardians (student_id, guardian_id, relation, is_primary)
         VALUES ($1, $2, $3, TRUE)
         ON CONFLICT (student_id, guardian_id) DO NOTHING`,
        [studentId, guardianId, 'Father']
      );
    }

    logger.info('Tenant defaults seeded', { schoolId, academicYear: yearLabel });

    return {
      schoolId,
      academicYear: yearLabel,
      divisionsSeeded: divisionNames.length,
      gradesSeeded: DEFAULT_GRADES.length,
    };
  });
}
