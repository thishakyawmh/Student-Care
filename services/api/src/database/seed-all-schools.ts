import { logger } from '../config/logger';
import { hashNic, encryptNic } from '../modules/students/nic-crypto.util';
import { dbManager } from './connection-manager';

interface SchoolRow {
  id: string;
  code: string;
  name: string;
  district: string | null;
  status: string;
}

interface StaffSeed {
  name: string;
  emailPrefix: string;
  phoneSuffix: string;
  designation: string;
  role: 'Class Teacher' | 'Subject Teacher' | 'Section Head' | 'Department Head';
}

interface StreamSpec {
  gradeLevel: number;
  gradeName: string;
  division: 'PRIMARY' | 'SECONDARY' | 'TERTIARY';
  section: string;
  room: string;
  birthYear: number;
  teacherIdx: number;
}

const DEFAULT_GRADES: Array<{
  level: number;
  name: string;
  division: 'PRIMARY' | 'SECONDARY' | 'TERTIARY';
}> = [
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

const STREAM_SPECS: StreamSpec[] = [
  { gradeLevel: 1, gradeName: 'Grade 1', division: 'PRIMARY', section: 'A', room: 'Block A - 101', birthYear: 2021, teacherIdx: 0 },
  { gradeLevel: 4, gradeName: 'Grade 4', division: 'PRIMARY', section: 'A', room: 'Block A - 104', birthYear: 2018, teacherIdx: 1 },
  { gradeLevel: 5, gradeName: 'Grade 5', division: 'PRIMARY', section: 'B', room: 'Block A - 105', birthYear: 2017, teacherIdx: 2 },
  { gradeLevel: 8, gradeName: 'Grade 8', division: 'SECONDARY', section: 'A', room: 'Block B - 204', birthYear: 2014, teacherIdx: 3 },
  { gradeLevel: 12, gradeName: 'Grade 12', division: 'TERTIARY', section: 'A', room: 'Block C - 301', birthYear: 2010, teacherIdx: 4 },
];

const STAFF_SEEDS: StaffSeed[] = [
  { name: 'Nimali Perera', emailPrefix: 'nimali.perera', phoneSuffix: '1012201', designation: 'Primary Class Teacher', role: 'Class Teacher' },
  { name: 'Kumari Jayawardena', emailPrefix: 'kumari.jayawardena', phoneSuffix: '1012202', designation: 'Grade 5 Scholarship Lead', role: 'Class Teacher' },
  { name: 'Ruwan Wickramasinghe', emailPrefix: 'ruwan.wickrama', phoneSuffix: '1012203', designation: 'Senior Science Teacher', role: 'Class Teacher' },
  { name: 'Sandya Karunaratne', emailPrefix: 'sandya.karuna', phoneSuffix: '1012204', designation: 'Mathematics Coordinator', role: 'Class Teacher' },
  { name: 'Dinesh Senanayake', emailPrefix: 'dinesh.sena', phoneSuffix: '1012205', designation: 'Advanced Level Head', role: 'Section Head' },
  { name: 'Dilani Fernando', emailPrefix: 'dilani.fernando', phoneSuffix: '1012206', designation: 'English Subject Lead', role: 'Department Head' },
];

const MALE_NAMES: string[] = [
  'Kavindu Bandara',
  'Sithum Wijesinghe',
  'Ravindu Karunaratne',
  'Pasindu Fernando',
  'Supun Jayawardena',
  'Janith Wickramasinghe',
  'Chamindu Herath',
  'Dulaj Ratnayake',
  'Isuru Gamage',
  'Tharindu Liyanage',
  'Ashan Silva',
  'Nadeesha Gunasekara',
  'Pawan Rajapaksha',
  'Lahiru Dissanayake',
  'Dinuka Samarasinghe',
  'Chathura Ekanayake',
  'Harsha Abeysinghe',
  'Shehan Kodithuwakku',
  'Nipun De Silva',
  'Minura Pathirana',
];

const FEMALE_NAMES: string[] = [
  'Tharushi Jayawardena',
  'Dinithi Senanayake',
  'Nethmi Rajapaksha',
  'Imasha Ranasinghe',
  'Hiruni Dissanayake',
  'Sanduni Silva',
  'Rashmi Gunawardena',
  'Ayesha De Silva',
  'Malshi Samaraweera',
  'Dilini Jayasinghe',
  'Kavindi Perera',
  'Oshadi Fernando',
  'Senuri Wickramasinghe',
  'Piyumi Bandara',
  'Sachini Herath',
  'Hasini Karunaratne',
  'Dewmi Ratnayake',
  'Sasini Liyanage',
  'Thilini Gunasekara',
  'Anuththara Abeysekera',
];

const PARENT_FIRST_NAMES = [
  'Kamal', 'Ranjith', 'Nalin', 'Priyantha', 'Suresh',
  'Mahesh', 'Bandula', 'Wasantha', 'Lalith', 'Upul',
  'Anura', 'Chaminda', 'Pradeep', 'Rohana', 'Gamini',
  'Jayantha', 'Sarath', 'Ajith', 'Nihal', 'Chandana',
];

const STREET_NAMES_COLOMBO = [
  'No. 14, Ward Place, Colombo 07',
  'No. 42, Rosmead Place, Colombo 07',
  'No. 88, High Level Road, Nugegoda',
  'No. 19, Nawala Road, Rajagiriya',
  'No. 27, Havelock Road, Colombo 05',
  'No. 63, Baseline Road, Colombo 09',
  'No. 51, Kotte Road, Ethul Kotte',
  'No. 105, Galle Road, Mount Lavinia',
  'No. 31, Parliament Road, Pelawatte',
  'No. 74, Dehiwala Road, Boralesgamuwa',
];

const STREET_NAMES_GAMPAHA = [
  'No. 18, Colombo Road, Gampaha',
  'No. 45, Bandaranayake Mawatha, Gampaha',
  'No. 12, Minuwangoda Road, Ja-Ela',
  'No. 76, Kandy Road, Yakkala',
  'No. 33, Veyangoda Road, Minuwangoda',
  'No. 54, Mirigama Road, Veyangoda',
  'No. 29, Negombo Road, Wattala',
  'No. 61, Ganemulla Road, Kadawatha',
  'No. 92, Kirindiwela Road, Gampaha',
  'No. 15, Oruthota Road, Gampaha',
];

const SUBJECTS = [
  'Mathematics',
  'Science',
  'English Language',
  'Sinhala Language',
  'History',
  'ICT',
] as const;

const TERMS = ['Term 1', 'Term 2', 'Term 3'] as const;

function computeGradeLetter(marks: number): 'A' | 'B' | 'C' | 'S' | 'F' {
  if (marks >= 75) return 'A';
  if (marks >= 65) return 'B';
  if (marks >= 55) return 'C';
  if (marks >= 35) return 'S';
  return 'F';
}

function getRemark(marks: number): string {
  if (marks >= 85) return 'Outstanding performance and strong analytical work.';
  if (marks >= 75) return 'Very good mastery of subject concepts.';
  if (marks >= 65) return 'Good steady progress across topics.';
  if (marks >= 55) return 'Satisfactory effort; keep practicing key exercises.';
  return 'Needs additional guided revision.';
}

function getColomboDates(): { todayDate: string; attendanceDates: string[] } {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const dayLabelFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Colombo',
    weekday: 'short',
  });

  const now = Date.now();
  const todayDate = formatter.format(new Date(now));
  const weekdays: string[] = [];

  for (let offset = 0; weekdays.length < 15 && offset < 35; offset++) {
    const dt = new Date(now - offset * 24 * 60 * 60 * 1000);
    const wd = dayLabelFormatter.format(dt);
    if (wd === 'Sat' || wd === 'Sun') continue;
    weekdays.unshift(formatter.format(dt));
  }

  if (!weekdays.includes(todayDate)) {
    weekdays.push(todayDate);
  }

  return { todayDate, attendanceDates: weekdays };
}

function buildStudentNames(
  school: SchoolRow,
  schoolIndex: number
): Array<{ name: string; gender: 'MALE' | 'FEMALE' }> {
  const lower = school.name.toLowerCase();
  const isGirlsSchool =
    lower.includes('balika') || lower.includes('yasodara') || lower.includes('rathnawali');
  const isBoysSchool = lower.includes('ananda');

  const result: Array<{ name: string; gender: 'MALE' | 'FEMALE' }> = [];
  for (let i = 0; i < 20; i++) {
    const rotated = (i + schoolIndex * 3) % 20;
    if (isGirlsSchool) {
      result.push({ name: FEMALE_NAMES[rotated], gender: 'FEMALE' });
    } else if (isBoysSchool) {
      result.push({ name: MALE_NAMES[rotated], gender: 'MALE' });
    } else if (i % 2 === 0) {
      result.push({ name: MALE_NAMES[rotated], gender: 'MALE' });
    } else {
      result.push({ name: FEMALE_NAMES[rotated], gender: 'FEMALE' });
    }
  }
  return result;
}

async function seedSingleSchool(
  school: SchoolRow,
  schoolIndex: number,
  totalSchools: number,
  attendanceDates: string[],
  firstParentId: string | null
) {
  const startedAt = Date.now();
  console.log(`[${schoolIndex + 1}/${totalSchools}] Seeding ${school.name} (${school.code})...`);

  const cleanCode = school.code.replace(/[^A-Z0-9-]/gi, '').toUpperCase();
  const domainSlug = cleanCode.toLowerCase().replace(/[^a-z0-9]/g, '');
  const isColombo = (school.district || '').toLowerCase().includes('colombo');
  const addresses = isColombo ? STREET_NAMES_COLOMBO : STREET_NAMES_GAMPAHA;

  const seededStudentIds: string[] = [];

  await dbManager.withSchoolSchema(school.id, async (client) => {
    await client.query(
      `ALTER TABLE assessments
       ADD COLUMN IF NOT EXISTS class_stream_id UUID REFERENCES class_streams(id) ON DELETE SET NULL`
    );

    // 1. Clear all incomplete student-related records cleanly
    await client.query(`DELETE FROM assessment_marks`);
    await client.query(`DELETE FROM assessments`);
    await client.query(`DELETE FROM daily_attendance`);
    await client.query(`DELETE FROM attendance_anomalies`);
    await client.query(`DELETE FROM raw_gate_scans`);
    await client.query(`DELETE FROM student_guardians`);
    await client.query(`DELETE FROM guardians`);
    await client.query(`DELETE FROM notices WHERE target_type = 'STUDENT'`);
    await client.query(`DELETE FROM students`);

    // 2. Sync school_settings metadata
    await client.query(
      `UPDATE school_settings
       SET school_name = $1, school_code = $2, updated_at = NOW()`,
      [school.name, school.code]
    );

    // 3. Ensure Academic Year 2027 is current
    await client.query(`UPDATE academic_years SET is_current = FALSE WHERE year_label <> '2027'`);
    const yrRes = await client.query<{ id: string }>(
      `INSERT INTO academic_years (year_label, is_current)
       VALUES ('2027', TRUE)
       ON CONFLICT (year_label) DO UPDATE SET is_current = TRUE
       RETURNING id`
    );
    const academicYearId = yrRes.rows[0].id;

    // 4. Bulk upsert Divisions + Grades 1..13
    const divRes = await client.query<{ id: string; name: string }>(
      `INSERT INTO divisions (name)
       VALUES ('PRIMARY'), ('SECONDARY'), ('TERTIARY')
       ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
       RETURNING id, name`
    );
    const divisionMap = new Map(divRes.rows.map((r) => [r.name, r.id]));

    const gradeValues: string[] = [];
    const gradeParams: unknown[] = [];
    let gp = 1;
    for (const g of DEFAULT_GRADES) {
      gradeValues.push(`($${gp++}, $${gp++}, $${gp++})`);
      gradeParams.push(divisionMap.get(g.division)!, g.level, g.name);
    }
    const grdRowsRes = await client.query<{ id: string; level: number }>(
      `INSERT INTO grades (division_id, level, name)
       VALUES ${gradeValues.join(', ')}
       ON CONFLICT (level) DO UPDATE SET name = EXCLUDED.name, division_id = EXCLUDED.division_id
       RETURNING id, level`,
      gradeParams
    );
    const gradeIdByLevel = new Map(grdRowsRes.rows.map((r) => [r.level, r.id]));

    // 5. Bulk upsert 6 teachers
    const staffValues: string[] = [];
    const staffParams: unknown[] = [];
    let sp = 1;
    for (let t = 0; t < STAFF_SEEDS.length; t++) {
      const stf = STAFF_SEEDS[t];
      staffValues.push(`($${sp++}, $${sp++}, $${sp++}, $${sp++}, $${sp++}, 'ACTIVE')`);
      staffParams.push(
        stf.name,
        `${stf.emailPrefix}@${domainSlug}.lk`,
        `+9477${schoolIndex + 1}${stf.phoneSuffix}`,
        stf.designation,
        stf.role
      );
    }
    const staffRes = await client.query<{ id: string }>(
      `INSERT INTO staff (name, email, phone, designation, role, status)
       VALUES ${staffValues.join(', ')}
       ON CONFLICT (email) DO UPDATE SET
         name = EXCLUDED.name,
         designation = EXCLUDED.designation,
         role = EXCLUDED.role,
         status = 'ACTIVE'
       RETURNING id`,
      staffParams
    );
    const staffIds = staffRes.rows.map((r) => r.id);

    // 6. Clean empty class streams and upsert the 5 active target streams + teacher assignments
    await client.query(`DELETE FROM staff_class_assignments`);
    await client.query(`DELETE FROM class_streams`);

    const csValues: string[] = [];
    const csParams: unknown[] = [];
    let cp = 1;
    for (const spec of STREAM_SPECS) {
      csValues.push(`($${cp++}, $${cp++}, $${cp++}, $${cp++}, $${cp++}, 'ACTIVE')`);
      csParams.push(
        academicYearId,
        gradeIdByLevel.get(spec.gradeLevel)!,
        spec.section,
        spec.room,
        staffIds[spec.teacherIdx]
      );
    }
    const csRes = await client.query<{ id: string; grade_id: string; section: string }>(
      `INSERT INTO class_streams (academic_year_id, grade_id, section, room, class_teacher_id, status)
       VALUES ${csValues.join(', ')}
       ON CONFLICT (academic_year_id, grade_id, section) DO UPDATE SET
         class_teacher_id = COALESCE(class_streams.class_teacher_id, EXCLUDED.class_teacher_id),
         room = COALESCE(class_streams.room, EXCLUDED.room),
         status = 'ACTIVE'
       RETURNING id, grade_id, section`,
      csParams
    );

    const streamInfos = STREAM_SPECS.map((spec) => {
      const gradeId = gradeIdByLevel.get(spec.gradeLevel)!;
      const found = csRes.rows.find((r) => r.grade_id === gradeId && r.section === spec.section)!;
      return {
        id: found.id,
        gradeId,
        gradeLevel: spec.gradeLevel,
        gradeName: spec.gradeName,
        section: spec.section,
        birthYear: spec.birthYear,
        teacherId: staffIds[spec.teacherIdx],
      };
    });

    const assignValues: string[] = [];
    const assignParams: unknown[] = [];
    let ap = 1;
    for (const stInfo of streamInfos) {
      assignValues.push(`($${ap++}, $${ap++}, 'Homeroom')`);
      assignParams.push(stInfo.teacherId, stInfo.id);
    }
    await client.query(
      `INSERT INTO staff_class_assignments (staff_id, class_stream_id, subject_name)
       VALUES ${assignValues.join(', ')}
       ON CONFLICT (staff_id, class_stream_id, subject_name) DO NOTHING`,
      assignParams
    );

    // 7. Ensure at least 1 active biometric device exists
    let deviceId: string;
    const devCheck = await client.query<{ id: string }>(
      `SELECT id FROM biometric_devices WHERE is_active = TRUE LIMIT 1`
    );
    if (devCheck.rows.length > 0) {
      deviceId = devCheck.rows[0].id;
    } else {
      const devIns = await client.query<{ id: string }>(
        `INSERT INTO biometric_devices (
           device_code, device_name, location_label, block_id, secret_hash, is_active, last_seen_at
         ) VALUES ($1, 'Main Gate Scanner 01', 'Main Entrance Gate', 'GATE-1', 'seeded_local_dev_hash', TRUE, NOW())
         ON CONFLICT (device_code) DO UPDATE SET is_active = TRUE
         RETURNING id`,
        [`${cleanCode}-GATE-01`]
      );
      deviceId = devIns.rows[0].id;
    }

    // 8. Bulk insert 20 complete students, 20 guardians, and 20 student_guardians links
    const studentRoster = buildStudentNames(school, schoolIndex);
    const stuValues: string[] = [];
    const stuParams: unknown[] = [];
    let stp = 1;

    const grdValues: string[] = [];
    const grdParams: unknown[] = [];
    let grp = 1;

    const studentStreamIndices: number[] = [];

    for (let i = 0; i < 20; i++) {
      const streamIdx = Math.floor(i / 4);
      studentStreamIndices.push(streamIdx);
      const rollNo = String((i % 4) + 1).padStart(2, '0');
      const stream = streamInfos[streamIdx];
      const profile = studentRoster[i];
      const admissionNo = `${cleanCode}-2027-${String(i + 1).padStart(3, '0')}`;
      const month = String(((i * 3) % 12) + 1).padStart(2, '0');
      const day = String(((i * 5) % 27) + 1).padStart(2, '0');
      const dob = `${stream.birthYear}-${month}-${day}`;
      const address = addresses[i % addresses.length];

      stuValues.push(`($${stp++}, $${stp++}, $${stp++}, $${stp++}::date, $${stp++}, $${stp++}, $${stp++}, 'ACTIVE')`);
      stuParams.push(admissionNo, profile.name, profile.gender, dob, stream.id, rollNo, address);

      const lastName = profile.name.split(' ').slice(-1)[0];
      const guardianName = `${PARENT_FIRST_NAMES[i % PARENT_FIRST_NAMES.length]} ${lastName}`;
      const guardianPhone = `+9477${String(2000000 + schoolIndex * 10000 + i * 37)}`;
      const nicPlain =
        school.code === 'COL-ANA-01' && i === 0
          ? '197812345678'
          : school.code === 'COL-ANA-01' && i === 1
            ? '200012345678'
            : `${1974 + (i % 15)}${String(schoolIndex + 1).padStart(2, '0')}${String(100000 + i * 1973).slice(0, 6)}`;
      const appLinked = school.code === 'COL-ANA-01' && i < 2 && Boolean(firstParentId);

      grdValues.push(`($${grp++}, $${grp++}, $${grp++}, $${grp++}, $${grp++}, $${grp++})`);
      grdParams.push(guardianName, guardianPhone, encryptNic(nicPlain), hashNic(nicPlain), address, appLinked);
    }

    const stuInserted = await client.query<{ id: string; admission_no: string; name: string }>(
      `INSERT INTO students (
         admission_no, name, gender, dob, class_stream_id, roll_no, address, status
       ) VALUES ${stuValues.join(', ')}
       RETURNING id, admission_no, name`,
      stuParams
    );

    const grdInserted = await client.query<{ id: string }>(
      `INSERT INTO guardians (name, phone, nic_encrypted, nic_hash, address, app_linked)
       VALUES ${grdValues.join(', ')}
       RETURNING id`,
      grdParams
    );

    const sgValues: string[] = [];
    const sgParams: unknown[] = [];
    let sgp = 1;
    for (let i = 0; i < 20; i++) {
      seededStudentIds.push(stuInserted.rows[i].id);
      sgValues.push(`($${sgp++}, $${sgp++}, 'Father', TRUE)`);
      sgParams.push(stuInserted.rows[i].id, grdInserted.rows[i].id);
    }
    await client.query(
      `INSERT INTO student_guardians (student_id, guardian_id, relation, is_primary)
       VALUES ${sgValues.join(', ')}`,
      sgParams
    );

    // 9. Bulk insert all 90 published Term 1/2/3 Assessments & all 360 Marks
    const asmtValues: string[] = [];
    const asmtParams: unknown[] = [];
    let asp = 1;

    for (const stream of streamInfos) {
      for (const term of TERMS) {
        for (let subIdx = 0; subIdx < SUBJECTS.length; subIdx++) {
          const subject = SUBJECTS[subIdx];
          const title = `${term} Evaluation - ${stream.gradeName} ${stream.section}`;
          asmtValues.push(
            `($${asp++}, $${asp++}, $${asp++}, $${asp++}, $${asp++}, $${asp++}, 100, TRUE, NOW(), $${asp++})`
          );
          asmtParams.push(
            academicYearId,
            stream.gradeId,
            stream.id,
            title,
            term,
            subject,
            staffIds[subIdx % staffIds.length]
          );
        }
      }
    }

    const asmtInserted = await client.query<{
      id: string;
      class_stream_id: string;
      term: string;
      subject: string;
    }>(
      `INSERT INTO assessments (
         academic_year_id, grade_id, class_stream_id, title, term, subject,
         max_marks, published, published_at, created_by
       ) VALUES ${asmtValues.join(', ')}
       RETURNING id, class_stream_id, term, subject`,
      asmtParams
    );

    const markValues: string[] = [];
    const markParams: unknown[] = [];
    let mp = 1;

    for (let aIdx = 0; aIdx < asmtInserted.rows.length; aIdx++) {
      const asmt = asmtInserted.rows[aIdx];
      const streamIdx = streamInfos.findIndex((s) => s.id === asmt.class_stream_id);
      const termIdx = TERMS.indexOf(asmt.term as (typeof TERMS)[number]);
      const subIdx = SUBJECTS.indexOf(asmt.subject as (typeof SUBJECTS)[number]);

      const streamStudentIndices = [0, 1, 2, 3].map((offset) => streamIdx * 4 + offset);
      for (let localIdx = 0; localIdx < streamStudentIndices.length; localIdx++) {
        const stuGlobalIdx = streamStudentIndices[localIdx];
        const studentId = stuInserted.rows[stuGlobalIdx].id;
        const marks = Math.min(98, 58 + ((schoolIndex * 7 + localIdx * 9 + termIdx * 4 + subIdx * 6) % 39));
        markValues.push(`($${mp++}, $${mp++}, $${mp++}, $${mp++}, $${mp++})`);
        markParams.push(asmt.id, studentId, marks, computeGradeLetter(marks), getRemark(marks));
      }
    }

    await client.query(
      `INSERT INTO assessment_marks (assessment_id, student_id, marks, grade_letter, remarks)
       VALUES ${markValues.join(', ')}`,
      markParams
    );

    // 10. Bulk insert all daily_attendance rows (all 20 students × attendanceDates)
    const attValues: string[] = [];
    const attParams: unknown[] = [];
    let atp = 1;

    for (let dIdx = 0; dIdx < attendanceDates.length; dIdx++) {
      const attDate = attendanceDates[dIdx];
      for (let sIdx = 0; sIdx < 20; sIdx++) {
        const studentId = stuInserted.rows[sIdx].id;
        const selector = (sIdx + dIdx + schoolIndex) % 20;
        let status: 'PRESENT' | 'LATE' | 'ABSENT' = 'PRESENT';
        let lateMinutes = 0;
        let firstInAt: string | null = `${attDate}T07:${String(22 + (sIdx % 18)).padStart(2, '0')}:00+05:30`;
        let lastOutAt: string | null = `${attDate}T13:${String(30 + (sIdx % 10)).padStart(2, '0')}:00+05:30`;
        let totalMinutes = 365;
        let source: 'BIOMETRIC' | 'ROLL_CALL' = 'BIOMETRIC';

        if (selector === 19) {
          status = 'ABSENT';
          firstInAt = null;
          lastOutAt = null;
          totalMinutes = 0;
          source = 'ROLL_CALL';
        } else if (selector === 18) {
          status = 'LATE';
          lateMinutes = 12 + (sIdx % 15);
          firstInAt = `${attDate}T07:${String(48 + (sIdx % 10)).padStart(2, '0')}:00+05:30`;
          totalMinutes = 340;
        }

        attValues.push(
          `($${atp++}, $${atp++}::date, $${atp++}, $${atp++}, $${atp++}::timestamptz, $${atp++}::timestamptz, $${atp++}, $${atp++}, FALSE)`
        );
        attParams.push(
          studentId,
          attDate,
          status,
          source,
          firstInAt,
          lastOutAt,
          totalMinutes,
          lateMinutes
        );
      }
    }

    await client.query(
      `INSERT INTO daily_attendance (
         student_id, attendance_date, status, source,
         first_in_at, last_out_at, total_minutes_present, late_minutes, is_auto_absent
       ) VALUES ${attValues.join(', ')}`,
      attParams
    );

    // 11. Sample biometric raw gate scan for student #1
    const today = attendanceDates[attendanceDates.length - 1];
    await client.query(
      `INSERT INTO raw_gate_scans (
         device_id, student_id, fingerprint_template_id, scan_direction, scanned_at,
         device_sequence_no, is_duplicate, is_processed, raw_payload
       ) VALUES ($1, $2, $3, 'IN', $4::timestamptz, $5, FALSE, TRUE, '{"seeded":true}'::jsonb)
       ON CONFLICT (device_id, device_sequence_no) DO NOTHING`,
      [
        deviceId,
        stuInserted.rows[0].id,
        `FP-${cleanCode}-001`,
        `${today}T07:25:00+05:30`,
        Date.now() + schoolIndex,
      ]
    );

    // 12. Seed sample published school notices if empty
    const existingNotices = await client.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM notices`
    );
    if (Number(existingNotices.rows[0]?.cnt ?? 0) === 0) {
      await client.query(
        `INSERT INTO notices (title, body, priority, target_type, published_by_staff_id, status, published_at)
         VALUES
           ($1, $2, 'HIGH', 'ALL', $3, 'PUBLISHED', NOW()),
           ($4, $5, 'NORMAL', 'ALL', $3, 'PUBLISHED', NOW() - INTERVAL '2 days')`,
        [
          `${school.name} Term 1 Progress Reports Published`,
          'Term 1 subject examination marks and grade reports are now available in the student portal and mobile app.',
          staffIds[0],
          'Morning Gate & Biometric Arrival Reminder',
          'Students are kindly reminded to arrive before 07:35 AM for morning gate check-in and assembly.',
        ]
      );
    }
  });

  console.log(
    `[${schoolIndex + 1}/${totalSchools}] Done ${school.code} in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`
  );

  return {
    schoolId: school.id,
    schoolCode: school.code,
    schoolName: school.name,
    studentsSeeded: 20,
    firstTwoStudentIds: seededStudentIds.slice(0, 2),
  };
}

async function main() {
  const { attendanceDates } = getColomboDates();

  const { schools, parentIdentities } = await dbManager.withControlSchema(async (client) => {
    await client.query(`DELETE FROM parent_link_audit_logs`);
    await client.query(`DELETE FROM parent_student_associations`);

    const schoolsRes = await client.query<SchoolRow>(
      `SELECT id, code, name, district, status
       FROM schools
       WHERE status = 'ACTIVE'
       ORDER BY created_at ASC`
    );
    const parentsRes = await client.query<{ id: string; email: string }>(
      `SELECT id, email
       FROM central_parent_identities
       WHERE is_active = TRUE
       ORDER BY created_at ASC`
    );
    return {
      schools: schoolsRes.rows,
      parentIdentities: parentsRes.rows,
    };
  });

  const preferredParent =
    parentIdentities.find((p) => p.email === 'hirunthishakya.wmh25@gmail.com') ??
    parentIdentities[0] ??
    null;

  logger.info(`Clearing and seeding complete datasets for ${schools.length} active school(s)...`);

  const summaries = [];
  for (let i = 0; i < schools.length; i++) {
    const school = schools[i];
    const summary = await seedSingleSchool(
      school,
      i,
      schools.length,
      attendanceDates,
      preferredParent?.id ?? null
    );
    summaries.push(summary);

    if (school.code === 'COL-ANA-01' && preferredParent) {
      await dbManager.withSchoolSchema(school.id, async (sc) => {
        const gRes = await sc.query<{ student_id: string; guardian_id: string }>(
          `SELECT sg.student_id, sg.guardian_id
           FROM student_guardians sg
           WHERE sg.student_id = ANY($1::uuid[])`,
          [summary.firstTwoStudentIds]
        );

        await dbManager.withControlSchema(async (ctrl) => {
          for (const row of gRes.rows) {
            await ctrl.query(
              `INSERT INTO parent_student_associations (
                 parent_identity_id, school_id, school_student_id, school_guardian_id,
                 relationship_type, linked_via, is_active
               ) VALUES ($1::uuid, $2, $3::uuid, $4::uuid, 'Father', 'SELF_VERIFICATION', TRUE)`,
              [preferredParent.id, school.id, row.student_id, row.guardian_id]
            );
          }
        });
      });
    }
  }

  console.log('\n=== SEEDING COMPLETE ===');
  const assessmentsPerSchool = STREAM_SPECS.length * TERMS.length * SUBJECTS.length;
  const marksPerSchool = 20 * TERMS.length * SUBJECTS.length;
  for (const s of summaries) {
    console.log(
      `• ${s.schoolName} (${s.schoolCode}): ${s.studentsSeeded} students, ${STREAM_SPECS.length} streams, ${STAFF_SEEDS.length} teachers, 20 guardians, ${assessmentsPerSchool} published term tests (${marksPerSchool} marks), ${attendanceDates.length * 20} attendance rows`
    );
  }
  console.log(
    `\nSample Mobile Parent Link Credentials (Ananda Collage Colombo):` +
    `\n  School Code: COL-ANA-01` +
    `\n  Student 1 Admission No: COL-ANA-2027-001 | Guardian NIC: 197812345678` +
    `\n  Student 2 Admission No: COL-ANA-2027-002 | Guardian NIC: 200012345678`
  );

  await dbManager.closeAll();
}

main().catch(async (err) => {
  console.error('Failed to seed all schools:', err);
  await dbManager.closeAll();
  process.exit(1);
});
