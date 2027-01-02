import { z } from 'zod';

export const ATTENDANCE_STATUSES = ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED', 'HALF_DAY'] as const;
export const ATTENDANCE_SOURCES = ['BIOMETRIC', 'ROLL_CALL', 'MANUAL_CORRECTION', 'AUTO_ABSENT'] as const;

export const dateStringSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');

export const dailyRegisterQuerySchema = z.object({
    date: dateStringSchema.optional(),
    classStreamId: z.string().uuid().optional(),
    gradeId: z.string().uuid().optional(),
    status: z.enum(ATTENDANCE_STATUSES).optional(),
    search: z.string().trim().optional(),
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(200).optional().default(50),
});

export const streamMetricsQuerySchema = z.object({
    date: dateStringSchema.optional(),
});

export const studentHistoryQuerySchema = z.object({
    from: dateStringSchema.optional(),
    to: dateStringSchema.optional(),
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(200).optional().default(50),
});

export const monthlyCalendarQuerySchema = z.object({
    month: z.string().regex(/^\d{4}-\d{2}$/, 'Expected YYYY-MM').optional(),
});

export const rollCallSubmitSchema = z.object({
    date: dateStringSchema,
    classStreamId: z.string().uuid(),
    entries: z.array(
        z.object({
            studentId: z.string().uuid(),
            status: z.enum(ATTENDANCE_STATUSES),
            remarks: z.string().trim().max(300).optional(),
        })
    ).min(1).max(200),
});

export const manualCorrectionSchema = z.object({
    status: z.enum(ATTENDANCE_STATUSES),
    remarks: z.string().trim().max(300).optional(),
    reason: z.string().trim().min(2).max(300),
});

export type DailyRegisterQuery = z.infer<typeof dailyRegisterQuerySchema>;
export type StreamMetricsQuery = z.infer<typeof streamMetricsQuerySchema>;
export type StudentHistoryQuery = z.infer<typeof studentHistoryQuerySchema>;
export type MonthlyCalendarQuery = z.infer<typeof monthlyCalendarQuerySchema>;
export type RollCallSubmitInput = z.infer<typeof rollCallSubmitSchema>;
export type ManualCorrectionInput = z.infer<typeof manualCorrectionSchema>;
