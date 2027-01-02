import { env } from '../../config/env';
import { dbManager } from '../../database/connection-manager';

const DASHBOARD_CACHE_TTL_MS = 5_000;
let cachedDashboardOverview: { value: PlatformDashboardOverview; expiresAt: number } | null = null;

/**
 * Clears the short-lived dashboard aggregate cache after mutating platform actions.
 */
export function invalidatePlatformDashboardCache(): void {
  cachedDashboardOverview = null;
}

export const SRI_LANKA_PROVINCES = [
  'Western',
  'Central',
  'Southern',
  'North Western',
  'Sabaragamuwa',
  'Uva',
  'North Central',
  'Eastern',
  'Northern',
] as const;

export interface AttendanceTrendPoint {
  date: string;
  label: string;
  presentCount: number;
  totalMarked: number;
  rate: number;
}

export interface NationalPlatformKpis {
  totalSchools: number;
  activeSchools: number;
  pendingSchools: number;
  suspendedSchools: number;
  totalStudents: number;
  activeStudents: number;
  totalParents: number;
  linkedParents: number;
  linkedParentsPercentage: number;
  averageAttendanceToday: number;
  activeProvisioningJobs: number;
  failedProvisioningJobs: number;
}

export interface ProvincialBreakdownItem {
  province: string;
  schoolCount: number;
  activeSchoolCount: number;
  studentCount: number;
  percentage: number;
}

export interface DistrictBreakdownItem {
  district: string;
  province: string;
  schoolCount: number;
  studentCount: number;
}

export interface PlatformActivityItem {
  id: string;
  action: string;
  targetSchoolId: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface PlatformAlertItem {
  id: string;
  severity: 'info' | 'warning' | 'error';
  title: string;
  description: string;
}

export interface PlatformDashboardOverview {
  kpis: NationalPlatformKpis;
  provinces: ProvincialBreakdownItem[];
  districts: DistrictBreakdownItem[];
  attendanceTrend: AttendanceTrendPoint[];
  alerts: PlatformAlertItem[];
  recentActivities: PlatformActivityItem[];
  generatedAt: string;
}

interface SchoolAggregateRow {
  id: string;
  province: string | null;
  district?: string | null;
  status: string;
  schema_name: string;
}

interface ParentSummaryRow {
  total_parents: string;
  linked_parents: string;
}

interface JobCountsRow {
  active_jobs: string;
  failed_jobs: string;
}

interface ActivityRow {
  id: string;
  action: string;
  target_school_id: string | null;
  details: Record<string, unknown> | null;
  created_at: Date | string;
}

function getRecentColomboSchoolDays(schoolDaysCount: number): {
  todayDate: string;
  schoolDays: Array<{ date: string; label: string }>;
} {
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
  const schoolDays: Array<{ date: string; label: string }> = [];

  for (let offset = 0; schoolDays.length < schoolDaysCount && offset < 21; offset++) {
    const dt = new Date(now - offset * 24 * 60 * 60 * 1000);
    const label = dayLabelFormatter.format(dt);
    if (label === 'Sat' || label === 'Sun') {
      continue;
    }
    schoolDays.unshift({
      date: formatter.format(dt),
      label,
    });
  }

  return { todayDate, schoolDays };
}

interface TenantMetricsAggregation {
  studentCounts: Map<string, { total: number; active: number }>;
  attendanceTrend: AttendanceTrendPoint[];
  averageAttendanceToday: number;
}

async function aggregateTenantMetrics(
  schools: SchoolAggregateRow[]
): Promise<TenantMetricsAggregation> {
  const studentCounts = new Map<string, { total: number; active: number }>();
  const { todayDate, schoolDays } = getRecentColomboSchoolDays(5);
  const attendanceBuckets = new Map<string, { present: number; total: number }>();
  for (const day of schoolDays) {
    attendanceBuckets.set(day.date, { present: 0, total: 0 });
  }
  if (!attendanceBuckets.has(todayDate)) {
    attendanceBuckets.set(todayDate, { present: 0, total: 0 });
  }

  const activeSchools = schools.filter((s) => s.status === 'ACTIVE');

  if (activeSchools.length > 0) {
    const targetSchemas = activeSchools.map((s) => s.schema_name);
    const { schemasWithStudents, schemasWithAttendance } = await dbManager.withControlSchema(
      async (client) => {
        const res = await client.query<{ table_schema: string; table_name?: string }>(
          `SELECT table_schema, table_name
           FROM information_schema.tables
           WHERE table_schema = ANY($1::text[])
             AND table_name IN ('students', 'daily_attendance')
             AND table_type = 'BASE TABLE'`,
          [targetSchemas]
        );
        const studentsSet = new Set<string>();
        const attendanceSet = new Set<string>();
        for (const r of res.rows) {
          if (!r.table_name || r.table_name === 'students') {
            studentsSet.add(r.table_schema);
          }
          if (r.table_name === 'daily_attendance') {
            attendanceSet.add(r.table_schema);
          }
        }
        return { schemasWithStudents: studentsSet, schemasWithAttendance: attendanceSet };
      }
    );

    const startDate = schoolDays[0]?.date ?? todayDate;
    const endDate = todayDate;

    await Promise.all(
      activeSchools.map(async (school) => {
        const hasStudents = schemasWithStudents.has(school.schema_name);
        const hasAttendance = schemasWithAttendance.has(school.schema_name);
        if (!hasStudents && !hasAttendance) {
          return;
        }

        await dbManager.withSchoolSchema(school.id, async (client) => {
          const stuRes = hasStudents
            ? await client.query<{ total: string; active: string }>(
                `SELECT
                   COUNT(*)::text AS total,
                   COUNT(*) FILTER (WHERE status = 'ACTIVE')::text AS active
                 FROM students`
              )
            : null;

          const attRes = hasAttendance
            ? await client.query<{
                date_str: string;
                present_count: string;
                total_marked: string;
              }>(
                `SELECT
                   attendance_date::text AS date_str,
                   COUNT(*) FILTER (WHERE status IN ('PRESENT', 'LATE', 'HALF_DAY'))::text AS present_count,
                   COUNT(*)::text AS total_marked
                 FROM daily_attendance
                 WHERE attendance_date >= $1::date
                   AND attendance_date <= $2::date
                 GROUP BY attendance_date`,
                [startDate, endDate]
              )
            : null;

          if (stuRes) {
            const row = stuRes.rows[0] ?? { total: '0', active: '0' };
            studentCounts.set(school.id, {
              total: Number(row.total),
              active: Number(row.active),
            });
          }

          if (attRes) {
            for (const row of attRes.rows) {
              const key = row.date_str.slice(0, 10);
              const bucket = attendanceBuckets.get(key);
              if (bucket) {
                bucket.present += Number(row.present_count);
                bucket.total += Number(row.total_marked);
              }
            }
          }
        });
      })
    );
  }

  const attendanceTrend: AttendanceTrendPoint[] = schoolDays.map((day) => {
    const bucket = attendanceBuckets.get(day.date) ?? { present: 0, total: 0 };
    const rate =
      bucket.total > 0 ? Number(((bucket.present / bucket.total) * 100).toFixed(1)) : 0;
    return {
      date: day.date,
      label: day.label,
      presentCount: bucket.present,
      totalMarked: bucket.total,
      rate,
    };
  });

  const todayBucket = attendanceBuckets.get(todayDate) ?? { present: 0, total: 0 };
  const averageAttendanceToday =
    todayBucket.total > 0
      ? Number(((todayBucket.present / todayBucket.total) * 100).toFixed(1))
      : 0;

  return {
    studentCounts,
    attendanceTrend,
    averageAttendanceToday,
  };
}

function buildProvincialBreakdown(
  schools: SchoolAggregateRow[],
  studentCounts: Map<string, { total: number; active: number }>
): ProvincialBreakdownItem[] {
  const bucket = new Map<string, { schools: number; activeSchools: number; students: number }>();

  for (const province of SRI_LANKA_PROVINCES) {
    bucket.set(province, { schools: 0, activeSchools: 0, students: 0 });
  }

  for (const school of schools) {
    const cleanedProvince = school.province?.trim().replace(/\s+Province$/i, '');
    const provinceKey = cleanedProvince || 'Unassigned';
    const current = bucket.get(provinceKey) ?? { schools: 0, activeSchools: 0, students: 0 };
    const tenantStudents = studentCounts.get(school.id)?.total ?? 0;

    current.schools += 1;
    if (school.status === 'ACTIVE') {
      current.activeSchools += 1;
    }
    current.students += tenantStudents;
    bucket.set(provinceKey, current);
  }

  const grandTotalStudents = Array.from(bucket.values()).reduce((sum, b) => sum + b.students, 0);
  const grandTotalSchools = schools.length;

  return Array.from(bucket.entries()).map(([province, stats]) => {
    const denominator = grandTotalStudents > 0 ? grandTotalStudents : grandTotalSchools;
    const numerator = grandTotalStudents > 0 ? stats.students : stats.schools;
    const percentage =
      denominator > 0 ? Number(((numerator / denominator) * 100).toFixed(1)) : 0;

    return {
      province,
      schoolCount: stats.schools,
      activeSchoolCount: stats.activeSchools,
      studentCount: stats.students,
      percentage,
    };
  });
}

function buildDistrictBreakdown(
  schools: SchoolAggregateRow[],
  studentCounts: Map<string, { total: number; active: number }>
): DistrictBreakdownItem[] {
  const bucket = new Map<string, DistrictBreakdownItem>();

  for (const school of schools) {
    const cleanedDistrict = school.district?.trim().replace(/\s+District$/i, '');
    if (!cleanedDistrict) continue;
    const cleanedProvince = school.province?.trim().replace(/\s+Province$/i, '') || 'Unassigned';
    const key = `${cleanedProvince.toLowerCase()}::${cleanedDistrict.toLowerCase()}`;
    const existing = bucket.get(key) ?? {
      district: cleanedDistrict,
      province: cleanedProvince,
      schoolCount: 0,
      studentCount: 0,
    };
    existing.schoolCount += 1;
    existing.studentCount += studentCounts.get(school.id)?.total ?? 0;
    bucket.set(key, existing);
  }

  return Array.from(bucket.values());
}

function buildOperationalAlerts(kpis: NationalPlatformKpis): PlatformAlertItem[] {
  const alerts: PlatformAlertItem[] = [];

  if (kpis.failedProvisioningJobs > 0) {
    alerts.push({
      id: 'failed-provisioning',
      severity: 'error',
      title: `${kpis.failedProvisioningJobs} Provisioning Job(s) Require Attention`,
      description:
        'Review failed schema provisioning jobs in the Schools directory to retry or clean up.',
    });
  }

  if (kpis.pendingSchools > 0) {
    alerts.push({
      id: 'pending-schools',
      severity: 'warning',
      title: `${kpis.pendingSchools} School(s) Pending Provisioning`,
      description: 'Queued school registrations are awaiting schema provisioning completion.',
    });
  }

  return alerts;
}

/**
 * Computes national KPIs, 9-province distribution metrics, operational alerts,
 * and recent control audit activity for the Platform Admin portal.
 * Aggregates only anonymous counts across active school schemas (zero PII exposure).
 */
export async function getPlatformDashboardOverview(): Promise<PlatformDashboardOverview> {
  if (
    env.NODE_ENV !== 'test' &&
    cachedDashboardOverview &&
    cachedDashboardOverview.expiresAt > Date.now()
  ) {
    return cachedDashboardOverview.value;
  }

  const controlData = await dbManager.withControlSchema(async (client) => {
    const schoolsRes = await client.query<SchoolAggregateRow>(
      `SELECT id, province, district, status::text AS status, schema_name
       FROM schools
       WHERE status != 'ARCHIVED'`
    );
    const parentRes = await client.query<ParentSummaryRow>(
      `SELECT
         COUNT(*)::text AS total_parents,
         COUNT(*) FILTER (
           WHERE EXISTS (
             SELECT 1
             FROM parent_student_associations psa
             WHERE psa.parent_identity_id = central_parent_identities.id
               AND psa.is_active = TRUE
           )
         )::text AS linked_parents
       FROM central_parent_identities
       WHERE is_active = TRUE`
    );
    const jobsRes = await client.query<JobCountsRow>(
      `SELECT
         COUNT(*) FILTER (WHERE status IN ('QUEUED', 'IN_PROGRESS'))::text AS active_jobs,
         COUNT(*) FILTER (WHERE status = 'FAILED')::text AS failed_jobs
       FROM provisioning_jobs`
    );
    const activityRes = await client.query<ActivityRow>(
      `SELECT id, action, target_school_id, details, created_at
       FROM control_audit_logs
       ORDER BY created_at DESC
       LIMIT 10`
    );

    return {
      schools: schoolsRes.rows,
      parentSummary: parentRes.rows[0] ?? { total_parents: '0', linked_parents: '0' },
      jobCounts: jobsRes.rows[0] ?? { active_jobs: '0', failed_jobs: '0' },
      activities: activityRes.rows,
    };
  });

  const { studentCounts, attendanceTrend, averageAttendanceToday } =
    await aggregateTenantMetrics(controlData.schools);

  let totalStudents = 0;
  let activeStudents = 0;
  for (const counts of studentCounts.values()) {
    totalStudents += counts.total;
    activeStudents += counts.active;
  }

  const totalSchools = controlData.schools.length;
  const activeSchools = controlData.schools.filter((s) => s.status === 'ACTIVE').length;
  const pendingSchools = controlData.schools.filter((s) => s.status === 'PENDING_PROVISION').length;
  const suspendedSchools = controlData.schools.filter((s) => s.status === 'SUSPENDED').length;

  const totalParents = Number(controlData.parentSummary.total_parents);
  const linkedParents = Number(controlData.parentSummary.linked_parents);
  const linkedParentsPercentage =
    totalParents > 0 ? Number(((linkedParents / totalParents) * 100).toFixed(1)) : 0;

  const kpis: NationalPlatformKpis = {
    totalSchools,
    activeSchools,
    pendingSchools,
    suspendedSchools,
    totalStudents,
    activeStudents,
    totalParents,
    linkedParents,
    linkedParentsPercentage,
    averageAttendanceToday,
    activeProvisioningJobs: Number(controlData.jobCounts.active_jobs),
    failedProvisioningJobs: Number(controlData.jobCounts.failed_jobs),
  };

  const provinces = buildProvincialBreakdown(controlData.schools, studentCounts);
  const districts = buildDistrictBreakdown(controlData.schools, studentCounts);
  const alerts = buildOperationalAlerts(kpis);
  const recentActivities: PlatformActivityItem[] = controlData.activities.map((row) => ({
    id: row.id,
    action: row.action,
    targetSchoolId: row.target_school_id,
    details: row.details ?? {},
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : new Date(row.created_at).toISOString(),
  }));

  const overview: PlatformDashboardOverview = {
    kpis,
    provinces,
    districts,
    attendanceTrend,
    alerts,
    recentActivities,
    generatedAt: new Date().toISOString(),
  };

  if (env.NODE_ENV !== 'test') {
    cachedDashboardOverview = {
      value: overview,
      expiresAt: Date.now() + DASHBOARD_CACHE_TTL_MS,
    };
  }

  return overview;
}
