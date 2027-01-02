import { z } from 'zod';

export const dateStringSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');

export const attendanceSummaryQuerySchema = z.object({
    from: dateStringSchema,
    to: dateStringSchema,
    gradeId: z.string().uuid().optional(),
    format: z.enum(['json', 'csv']).optional().default('json'),
}).refine((data) => data.from <= data.to, {
    message: 'The from date must be before or equal to the to date.',
});

export const academicSummaryQuerySchema = z.object({
    academicYearId: z.string().uuid().optional(),
    gradeId: z.string().uuid().optional(),
    term: z.enum(['Term 1', 'Term 2', 'Term 3']).optional(),
    format: z.enum(['json', 'csv']).optional().default('json'),
});

export type AttendanceSummaryQuery = z.infer<typeof attendanceSummaryQuerySchema>;
export type AcademicSummaryQuery = z.infer<typeof academicSummaryQuerySchema>;