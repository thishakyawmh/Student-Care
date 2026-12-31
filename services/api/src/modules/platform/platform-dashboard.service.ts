import { dbManager } from '../../database/connection-manager';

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
  alerts: PlatformAlertItem[];
  recentActivities: PlatformActivityItem[];
  generatedAt: string;
}

interface SchoolAggregateRow {
  id: string;
  province: string | null;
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

async function aggregateTenantStudentCounts(
  schools: SchoolAggregateRow[]
): Promise<Map<string, { total: number; active: number }>> {
  const countsBySchoolId = new Map<string, { total: number; active: number }>();
  const activeSchools = schools.filter((s) => s.status === 'ACTIVE');

  if (activeSchools.length === 0) {
    return countsBySchoolId;
  }

  const targetSchemas = activeSchools.map((s) => s.schema_name);
  const schemasWithStudents = await dbManager.withControlSchema(async (client) => {
    const res = await client.query<{ table_schema: string }>(
      `SELECT table_schema
       FROM information_schema.tables
       WHERE table_schema = ANY($1::text[])
         AND table_name = 'students'
         AND table_type = 'BASE TABLE'`,
      [targetSchemas]
    );
    return new Set(res.rows.map((r) => r.table_schema));
  });

  for (const school of activeSchools) {
    if (!schemasWithStudents.has(school.schema_name)) {
      continue;
    }

    const row = await dbManager.withSchoolSchema(school.id, async (client) => {
      const res = await client.query<{ total: string; active: string }>(
        `SELECT
           COUNT(*)::text AS total,
           COUNT(*) FILTER (WHERE is_active = TRUE)::text AS active
         FROM students`
      );
      return res.rows[0] ?? { total: '0', active: '0' };
    });

    countsBySchoolId.set(school.id, {
      total: Number(row.total),
      active: Number(row.active),
    });
  }

  return countsBySchoolId;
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
  const controlData = await dbManager.withControlSchema(async (client) => {
    const schoolsRes = await client.query<SchoolAggregateRow>(
      `SELECT id, province, status::text AS status, schema_name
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

  const studentCounts = await aggregateTenantStudentCounts(controlData.schools);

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
    activeProvisioningJobs: Number(controlData.jobCounts.active_jobs),
    failedProvisioningJobs: Number(controlData.jobCounts.failed_jobs),
  };

  const provinces = buildProvincialBreakdown(controlData.schools, studentCounts);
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

  return {
    kpis,
    provinces,
    alerts,
    recentActivities,
    generatedAt: new Date().toISOString(),
  };
}
