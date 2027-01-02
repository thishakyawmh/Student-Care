import crypto from 'node:crypto';
import type { Request } from 'express';
import { dbManager } from '../../database/connection-manager';
import { createHttpError } from '../../utils/http';
import { hashNic } from '../students/nic-crypto.util';
import type { LinkChildInput } from './link-child.schema';

const MAX_PARENTS_PER_STUDENT = 2;

interface ControlSchoolRow {
    id: string;
    name: string;
    status: string;
    schema_name: string;
}

interface StudentByAdmissionRow {
    id: string;
    admission_no: string;
    name: string;
}

interface GuardianLinkRow {
    guardian_id: string;
    relation: string;
}

interface ExistingAssociationRow {
    id: string;
    is_active: boolean;
}

/**
 * Links an authenticated parent to a child by verifying:
 * 1. School exists and is ACTIVE in control.schools.
 * 2. Student exists in that school's schema by admission_no.
 * 3. A guardian row with matching NIC (hashed) is linked to that student.
 * 4. No duplicate active association already exists.
 *
 * On success: inserts into control.parent_student_associations and
 * writes an audit row to control.parent_link_audit_logs.
 */
export async function linkChildToParent(req: Request, input: LinkChildInput) {
    const parentIdentityId = req.auth?.sub;
    if (!parentIdentityId) {
        throw createHttpError(401, 'UNAUTHORIZED', 'Parent authentication context is required.');
    }
    if (req.auth?.realm !== 'PARENT') {
        throw createHttpError(403, 'FORBIDDEN_REALM', 'This endpoint requires PARENT realm.');
    }

    // 1. Verify school registry status (accepts either internal school ID or school code such as COL-ANA-01)
    const school = await dbManager.withControlSchema(async (client) => {
        const res = await client.query<ControlSchoolRow>(
            `SELECT id, name, status, schema_name
       FROM schools
       WHERE LOWER(id) = LOWER($1)
          OR UPPER(code) = UPPER($1)
       LIMIT 1`,
            [input.schoolId]
        );
        return res.rows[0] ?? null;
    });

    if (!school) {
        throw createHttpError(404, 'SCHOOL_NOT_FOUND', 'School not found.');
    }
    if (school.status !== 'ACTIVE') {
        throw createHttpError(403, 'SCHOOL_NOT_ACTIVE', `School '${school.id}' is ${school.status}.`);
    }

    // 2-3. Verify student + guardian NIC inside the resolved school schema
    const normalizedNic = input.guardianNic.trim().toUpperCase();
    const hmacHash = hashNic(normalizedNic);
    const sha256Hash = crypto.createHash('sha256').update(normalizedNic).digest('hex');

    const verification = await dbManager.withSchoolSchema(school.id, async (client) => {
        const studentRes = await client.query<StudentByAdmissionRow>(
            `SELECT id, admission_no, name
       FROM students
       WHERE UPPER(admission_no) = UPPER($1)
         AND status = 'ACTIVE'
       LIMIT 1`,
            [input.admissionNo]
        );
        const student = studentRes.rows[0] ?? null;
        if (!student) {
            return { student: null, guardianLink: null };
        }

        const guardianRes = await client.query<GuardianLinkRow>(
            `SELECT g.id AS guardian_id, sg.relation
       FROM guardians g
       JOIN student_guardians sg ON sg.guardian_id = g.id
       WHERE sg.student_id = $1
         AND (
           g.nic_hash = ANY($2::text[])
           OR UPPER(COALESCE(g.nic_encrypted, '')) = $3
         )
       LIMIT 1`,
            [student.id, [hmacHash, sha256Hash], normalizedNic]
        );

        return {
            student,
            guardianLink: guardianRes.rows[0] ?? null,
        };
    });

    if (!verification.student) {
        throw createHttpError(
            404,
            'STUDENT_NOT_FOUND',
            'No active student found with that admission number in the specified school.'
        );
    }

    if (!verification.guardianLink) {
        throw createHttpError(
            403,
            'GUARDIAN_VERIFICATION_FAILED',
            'The provided NIC does not match any guardian linked to this student.'
        );
    }

    const { student, guardianLink } = verification;

    // 4. Enforce max 2 active parent links per student, insert/reactivate association, and log audit
    const result = await dbManager.withControlSchema(async (client) => {
        // Serialize concurrent link attempts for the same student within this transaction
        await client.query(
            `SELECT pg_advisory_xact_lock(hashtext($1::text))`,
            [`link-child:${school.id}:${student.id}`]
        );

        const existingRes = await client.query<ExistingAssociationRow>(
            `SELECT id, is_active
       FROM parent_student_associations
       WHERE parent_identity_id = $1::uuid
         AND school_id = $2
         AND school_student_id = $3::uuid
       LIMIT 1`,
            [parentIdentityId, school.id, student.id]
        );

        const existing = existingRes.rows[0] ?? null;
        if (existing && existing.is_active) {
            throw createHttpError(
                409,
                'CHILD_ALREADY_LINKED',
                'This child is already linked to your parent account.'
            );
        }

        const activeCountRes = await client.query<{ active_count: number | string }>(
            `SELECT COUNT(*)::int AS active_count
       FROM parent_student_associations
       WHERE school_id = $1
         AND school_student_id = $2::uuid
         AND is_active = TRUE`,
            [school.id, student.id]
        );
        const activeParentCount = Number(activeCountRes.rows[0]?.active_count ?? 0);
        if (activeParentCount >= MAX_PARENTS_PER_STUDENT) {
            throw createHttpError(
                409,
                'MAX_PARENTS_REACHED',
                `This student is already linked to the maximum of ${MAX_PARENTS_PER_STUDENT} parent accounts. Unlink an existing parent account first to link another.`
            );
        }

        let associationId: string;
        if (existing && !existing.is_active) {
            const reactivate = await client.query<{ id: string }>(
                `UPDATE parent_student_associations
         SET is_active = TRUE,
             relationship_type = $1,
             linked_via = 'SELF_VERIFICATION',
             verified_at = CURRENT_TIMESTAMP
         WHERE id = $2
         RETURNING id`,
                [input.relationshipType, existing.id]
            );
            associationId = reactivate.rows[0]?.id ?? existing.id;
        } else {
            const inserted = await client.query<{ id: string }>(
                `INSERT INTO parent_student_associations (
           parent_identity_id, school_id, school_student_id,
           school_guardian_id, relationship_type, linked_via, is_active
         ) VALUES ($1, $2, $3, $4, $5, 'SELF_VERIFICATION', TRUE)
         RETURNING id`,
                [
                    parentIdentityId,
                    school.id,
                    student.id,
                    guardianLink.guardian_id,
                    input.relationshipType,
                ]
            );
            associationId = inserted.rows[0]?.id;
        }

        await client.query(
            `INSERT INTO parent_link_audit_logs (
         parent_identity_id, school_id, school_student_id, school_guardian_id,
         action, performed_by_type, performed_by_id, reason
       ) VALUES ($1::uuid, $2, $3::uuid, $4::uuid, 'CHILD_LINKED', 'PARENT', $5::varchar, $6)`,
            [
                parentIdentityId,
                school.id,
                student.id,
                guardianLink.guardian_id,
                parentIdentityId,
                `Self-verified via admission_no + NIC`,
            ]
        );

        return { associationId, student };
    });

    return {
        associationId: result.associationId,
        schoolId: school.id,
        schoolName: school.name,
        student: {
            id: result.student.id,
            admissionNo: result.student.admission_no,
            name: result.student.name,
        },
        guardianId: guardianLink.guardian_id,
        relationshipType: input.relationshipType,
        linkedVia: 'SELF_VERIFICATION',
    };
}

/**
 * Unlinks (soft-deactivates) a child association for the authenticated parent
 * and records a `'CHILD_UNLINKED'` security audit log in `control.parent_link_audit_logs`.
 */
export async function unlinkChildFromParent(
    req: Request,
    studentId: string,
    schoolIdOrCode: string
) {
    const parentIdentityId = req.auth?.sub;
    if (!parentIdentityId) {
        throw createHttpError(401, 'UNAUTHORIZED', 'Parent authentication context is required.');
    }
    if (req.auth?.realm !== 'PARENT') {
        throw createHttpError(403, 'FORBIDDEN_REALM', 'This endpoint requires PARENT realm.');
    }

    return dbManager.withControlSchema(async (client) => {
        const schoolRes = await client.query<{ id: string }>(
            `SELECT id
       FROM schools
       WHERE LOWER(id) = LOWER($1)
          OR UPPER(code) = UPPER($1)
       LIMIT 1`,
            [schoolIdOrCode]
        );
        const resolvedSchoolId = schoolRes.rows[0]?.id ?? schoolIdOrCode;

        const updated = await client.query<{
            id: string;
            school_guardian_id: string;
        }>(
            `UPDATE parent_student_associations
       SET is_active = FALSE
       WHERE parent_identity_id = $1::uuid
         AND school_id = $2
         AND school_student_id = $3::uuid
         AND is_active = TRUE
       RETURNING id, school_guardian_id`,
            [parentIdentityId, resolvedSchoolId, studentId]
        );

        const row = updated.rows[0] ?? null;
        if (!row) {
            throw createHttpError(
                404,
                'ASSOCIATION_NOT_FOUND',
                'No active student link was found for this account.'
            );
        }

        await client.query(
            `INSERT INTO parent_link_audit_logs (
         parent_identity_id, school_id, school_student_id, school_guardian_id,
         action, performed_by_type, performed_by_id, reason
       ) VALUES ($1::uuid, $2, $3::uuid, $4::uuid, 'CHILD_UNLINKED', 'PARENT', $5::varchar, $6)`,
            [
                parentIdentityId,
                resolvedSchoolId,
                studentId,
                row.school_guardian_id,
                parentIdentityId,
                'Unlinked by parent from mobile caregiver portal',
            ]
        );

        return {
            unlinked: true,
            associationId: row.id,
            schoolId: resolvedSchoolId,
            studentId,
        };
    });
}