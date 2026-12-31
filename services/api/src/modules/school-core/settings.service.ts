import type { Request } from 'express';
import { z } from 'zod';
import { withRequestTenant } from '../../middleware/tenant-context';
import { createHttpError } from '../../utils/http';

export const updateSchoolSettingsSchema = z.object({
    schoolName: z.string().min(2).max(200).optional(),
    principalName: z.string().min(2).max(150).optional(),
    email: z.string().email().optional(),
    phone: z.string().min(5).max(30).optional(),
    rollCallCutoff: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).optional(),
    autoPushEnabled: z.boolean().optional(),
});

export type UpdateSchoolSettingsInput = z.infer<typeof updateSchoolSettingsSchema>;

export async function getSchoolSettings(req: Request) {
    return withRequestTenant(req, async (client) => {
        const result = await client.query(
            `SELECT id, school_name AS "schoolName", school_code AS "schoolCode",
              principal_name AS "principalName", email, phone,
              roll_call_cutoff AS "rollCallCutoff",
              auto_push_enabled AS "autoPushEnabled",
              timezone, updated_at AS "updatedAt"
       FROM school_settings
       LIMIT 1`
        );

        if (result.rows.length === 0) {
            throw createHttpError(404, 'NOT_FOUND', 'School settings not found');
        }

        return result.rows[0];
    });
}

export async function updateSchoolSettings(req: Request, input: UpdateSchoolSettingsInput) {
    return withRequestTenant(req, async (client) => {
        const result = await client.query(
            `UPDATE school_settings
       SET school_name = COALESCE($1, school_name),
           principal_name = COALESCE($2, principal_name),
           email = COALESCE($3, email),
           phone = COALESCE($4, phone),
           roll_call_cutoff = COALESCE($5, roll_call_cutoff),
           auto_push_enabled = COALESCE($6, auto_push_enabled),
           updated_at = NOW()
       RETURNING id, school_name AS "schoolName", school_code AS "schoolCode",
                 principal_name AS "principalName", email, phone,
                 roll_call_cutoff AS "rollCallCutoff",
                 auto_push_enabled AS "autoPushEnabled",
                 timezone, updated_at AS "updatedAt"`,
            [
                input.schoolName ?? null,
                input.principalName ?? null,
                input.email ?? null,
                input.phone ?? null,
                input.rollCallCutoff ?? null,
                input.autoPushEnabled ?? null,
            ]
        );

        if (result.rows.length === 0) {
            throw createHttpError(404, 'NOT_FOUND', 'School settings not found');
        }

        return result.rows[0];
    });
}