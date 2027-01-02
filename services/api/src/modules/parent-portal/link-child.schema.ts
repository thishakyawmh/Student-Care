import { z } from 'zod';

export const linkChildSchema = z.object({
    schoolId: z
        .string()
        .trim()
        .min(2)
        .max(53)
        .regex(/^[a-zA-Z0-9_-]{2,53}$/, 'Invalid school ID or school code format'),
    admissionNo: z.string().trim().min(2).max(50),
    guardianNic: z.string().trim().min(5).max(20),
    relationshipType: z.string().trim().min(2).max(50).optional().default('GUARDIAN'),
});

export type LinkChildInput = z.infer<typeof linkChildSchema>;