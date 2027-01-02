import type { Request } from 'express';
import type { PoolClient } from 'pg';
import { withRequestTenant } from '../../middleware/tenant-context';
import { dbManager } from '../../database/connection-manager';
import { createHttpError } from '../../utils/http';

interface AttendanceSettingsRow {
    auto_absent_cutoff_time: string;
}

interface ActiveStudentRow {
    id: string;
}

interface AutoAbsenceResult {
    date: string;
    cutoffTime: string;
    evaluatedAt: string;
    markedAbsentCount: number;
    skippedCount: number;
}

function resolveDate(dateInput?: string): string {
    if (dateInput) {
        return dateInput;
    }
    return new Date().toISOString().slice(0, 10);
}

function timeToMinutes(timeStr: string): number {
    const [hh, mm] = timeStr.split(':').map(Number);
    return hh * 60 + mm;
}

function nowToMinutes(now: Date): number {
    return now.getHours() * 60 + now.getMinutes();
}

/**
 * Core auto-absence evaluation inside an open tenant transaction.
 * Inserts ABSENT rows for active students who have no attendance record
 * for the given date, only if the current time is past the configured
 * auto_absent_cutoff_time.
 */
async function evaluateAutoAbsence(
    client: PoolClient,
    date: string,
    force: boolean
): Promise<AutoAbsenceResult> {
    const settingsRes = await client.query<AttendanceSettingsRow>(
        `SELECT auto_absent_cutoff_time::text AS auto_absent_cutoff_time
     FROM attendance_settings
     LIMIT 1`
    );

    const cutoffTime = settingsRes.rows[0]?.auto_absent_cutoff_time ?? '10:00:00';
    const now = new Date();
    const isPastCutoff = nowToMinutes(now) >= timeToMinutes(cutoffTime);

    if (!isPastCutoff && !force) {
        throw createHttpError(
            400,
            'AUTO_ABSENCE_TOO_EARLY',
            `Auto-absence evaluation cannot run before the configured cutoff time (${cutoffTime}).`
        );
    }

    const activeStudents = await client.query<ActiveStudentRow>(
        `SELECT id FROM students WHERE status = 'ACTIVE'`
    );

    let markedAbsentCount = 0;
    let skippedCount = 0;

    for (const student of activeStudents.rows) {
        const insertRes = await client.query(
            `INSERT INTO daily_attendance (
         student_id, attendance_date, status, source, is_auto_absent
       ) VALUES ($1, $2, 'ABSENT', 'AUTO_ABSENT', TRUE)
       ON CONFLICT (student_id, attendance_date) DO NOTHING
       RETURNING id`,
            [student.id, date]
        );

        if (insertRes.rows.length > 0) {
            markedAbsentCount += 1;
        } else {
            skippedCount += 1;
        }
    }

    return {
        date,
        cutoffTime,
        evaluatedAt: now.toISOString(),
        markedAbsentCount,
        skippedCount,
    };
}

/**
 * Manual trigger for auto-absence evaluation (school admin route).
 * Respects the configured cutoff unless `force` is true.
 */
export async function runAutoAbsenceForRequest(
    req: Request,
    dateInput?: string,
    force = false
): Promise<AutoAbsenceResult> {
    const date = resolveDate(dateInput);
    return withRequestTenant(req, async (client) => {
        return evaluateAutoAbsence(client, date, force);
    });
}

/**
 * System-level entry point for a scheduled background worker.
 * Iterates over all ACTIVE schools in the control registry and runs
 * auto-absence evaluation inside each tenant schema.
 */
export async function runAutoAbsenceForAllSchools(
    dateInput?: string,
    force = false
): Promise<Array<{ schoolId: string; result?: AutoAbsenceResult; error?: string }>> {
    const date = resolveDate(dateInput);

    const schools = await dbManager.withControlSchema(async (client) => {
        const res = await client.query<{ id: string }>(
            `SELECT id FROM schools WHERE status = 'ACTIVE' ORDER BY id ASC`
        );
        return res.rows;
    });

    const outcomes: Array<{ schoolId: string; result?: AutoAbsenceResult; error?: string }> = [];

    for (const school of schools) {
        try {
            const result = await dbManager.withSchoolSchema(school.id, async (client) =>
                evaluateAutoAbsence(client, date, force)
            );
            outcomes.push({ schoolId: school.id, result });
        } catch (err: unknown) {
            outcomes.push({
                schoolId: school.id,
                error: err instanceof Error ? err.message : 'Unknown error',
            });
        }
    }

    return outcomes;
}