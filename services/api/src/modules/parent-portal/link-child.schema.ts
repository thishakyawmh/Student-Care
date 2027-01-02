import { z } from 'zod';

export const linkChildSchema = z.object({
    schoolId: z.string().trim().min(3).max(53).regex(/^[a-z0-9_]{3,53}$/, 'Invalid school ID format'),
    admissionNo: z.string().trim().min(2).max(50),
    guardianNic: z.string().trim().min(5).max(20),
    relationshipType: z.string().trim().min(2).max(50).optional().default('GUARDIAN'),
});

export type LinkChildInput = z.infer<typeof linkChildSchema>;