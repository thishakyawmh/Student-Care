import { z } from 'zod';

export const dateStringSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');

export const parentMonthlyCalendarQuerySchema = z.object({
    schoolId: z.string().trim().min(3).max(53),
    month: z.string().regex(/^\d{4}-\d{2}$/, 'Expected YYYY-MM').optional(),
});

export const parentScanHistoryQuerySchema = z.object({
    schoolId: z.string().trim().min(3).max(53),
    from: dateStringSchema.optional(),
    to: dateStringSchema.optional(),
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(200).optional().default(50),
});

export type ParentMonthlyCalendarQuery = z.infer<typeof parentMonthlyCalendarQuerySchema>;
export type ParentScanHistoryQuery = z.infer<typeof parentScanHistoryQuerySchema>;