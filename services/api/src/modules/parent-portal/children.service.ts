import type { Request } from 'express';
import { dbManager } from '../../database/connection-manager';
import { createHttpError } from '../../utils/http';

interface ParentAssociationRow {
    id: string;
    parent_identity_id: string;
    school_id: string;
    school_student_id: string;
    school_guardian_id: string;
    relationship_type: string;
    linked_via: string;
    is_active: boolean;
    verified_at: Date | string;
}

interface SchoolRegistryRow {
    id: string;
    name: string;
    code: string;
    status: string;
    schema_name: string;
}

interface StudentDetailRow {
    id: string;
    admission_no: string;
    name: string;
    gender: string | null;
    dob: Date | string | null;
    class_stream_id: string | null;
    roll_no: string | null;
    status: string;
    section: string | null;
    grade_name: string | null;
}

function toIso(val: Date | string | null | undefined): string | null {
    if (!val) return null;
    return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

/**
 * Resolves all children linked to the authenticated parent across every
 * school schema. The parent JWT must have realm = 'PARENT' and
 * `sub` = central_parent_identities.id.
 */
export async function listMyChildren(req: Request) {
    const parentIdentityId = req.auth?.sub;
    if (!parentIdentityId) {
        throw createHttpError(401, 'UNAUTHORIZED', 'Parent authentication context is required.');
    }
    if (req.auth?.realm !== 'PARENT') {
        throw createHttpError(403, 'FORBIDDEN_REALM', 'This endpoint requires PARENT realm.');
    }

    // 1. Load active associations + school registry from control schema
    const { associations, schoolsById } = await dbManager.withControlSchema(async (client) => {
        const assocRes = await client.query<ParentAssociationRow>(
            `SELECT id, parent_identity_id, school_id, school_student_id,
              school_guardian_id, relationship_type, linked_via,
              is_active, verified_at
       FROM parent_student_associations
       WHERE parent_identity_id = $1
         AND is_active = TRUE
       ORDER BY created_at ASC`,
            [parentIdentityId]
        );

        const schoolIds = Array.from(new Set(assocRes.rows.map((r) => r.school_id)));

        let schools: SchoolRegistryRow[] = [];
        if (schoolIds.length > 0) {
            const schoolRes = await client.query<SchoolRegistryRow>(
                `SELECT id, name, code, status, schema_name
         FROM schools
         WHERE id = ANY($1::varchar[])`,
                [schoolIds]
            );
            schools = schoolRes.rows;
        }

        const map = new Map<string, SchoolRegistryRow>();
        for (const s of schools) {
            map.set(s.id, s);
        }

        return { associations: assocRes.rows, schoolsById: map };
    });

    if (associations.length === 0) {
        return { children: [] };
    }

    // 2. For each association, open the child's verified school schema and
    //    fetch the student's summary details.
    const children: Array<Record<string, unknown>> = [];

    for (const assoc of associations) {
        const school = schoolsById.get(assoc.school_id);
        if (!school || school.status !== 'ACTIVE') {
            // Skip suspended/archived schools rather than failing the whole list
            continue;
        }

        try {
            const student = await dbManager.withSchoolSchema(assoc.school_id, async (client) => {
                const res = await client.query<StudentDetailRow>(
                    `SELECT st.id, st.admission_no, st.name, st.gender, st.dob,
                  st.class_stream_id, st.roll_no, st.status,
                  cs.section, g.name AS grade_name
           FROM students st
           LEFT JOIN class_streams cs ON cs.id = st.class_stream_id
           LEFT JOIN grades g ON g.id = cs.grade_id
           WHERE st.id = $1
           LIMIT 1`,
                    [assoc.school_student_id]
                );
                return res.rows[0] ?? null;
            });

            if (!student) {
                continue;
            }

            children.push({
                associationId: assoc.id,
                schoolId: school.id,
                schoolName: school.name,
                schoolCode: school.code,
                student: {
                    id: student.id,
                    admissionNo: student.admission_no,
                    name: student.name,
                    gender: student.gender,
                    dob: toIso(student.dob),
                    classStreamId: student.class_stream_id,
                    rollNo: student.roll_no,
                    status: student.status,
                    section: student.section,
                    gradeName: student.grade_name,
                },
                relationshipType: assoc.relationship_type,
                linkedVia: assoc.linked_via,
                verifiedAt: toIso(assoc.verified_at),
            });
        } catch {
            // Ignore individual tenant lookup errors to keep the list resilient
            continue;
        }
    }

    return { children };
}

/**
 * Verifies that the authenticated parent is linked to the given student
 * in the given school, and returns the verified schoolId + studentId.
 * Used by downstream parent attendance/results/notices endpoints.
 */
export async function verifyParentChildAccess(
    parentIdentityId: string,
    schoolId: string,
    studentId: string
): Promise<{ schoolId: string; studentId: string; guardianId: string; relationshipType: string }> {
    const row = await dbManager.withControlSchema(async (client) => {
        const res = await client.query<ParentAssociationRow>(
            `SELECT id, parent_identity_id, school_id, school_student_id,
              school_guardian_id, relationship_type, linked_via,
              is_active, verified_at
       FROM parent_student_associations
       WHERE parent_identity_id = $1
         AND school_id = $2
         AND school_student_id = $3
         AND is_active = TRUE
       LIMIT 1`,
            [parentIdentityId, schoolId, studentId]
        );
        return res.rows[0] ?? null;
    });

    if (!row) {
        throw createHttpError(
            403,
            'PARENT_CHILD_ACCESS_DENIED',
            'No verified parent-child association exists for this student.'
        );
    }

    return {
        schoolId: row.school_id,
        studentId: row.school_student_id,
        guardianId: row.school_guardian_id,
        relationshipType: row.relationship_type,
    };
}