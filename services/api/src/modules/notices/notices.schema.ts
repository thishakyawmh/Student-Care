import { z } from 'zod';

export const NOTICE_PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export const NOTICE_TARGET_TYPES = ['ALL', 'GRADE', 'CLASS_STREAM', 'STUDENT', 'STAFF'] as const;
export const NOTICE_STATUSES = ['DRAFT', 'PUBLISHED', 'ARCHIVED'] as const;

export const createNoticeSchema = z.object({
    title: z.string().trim().min(2).max(255),
    body: z.string().trim().min(2).max(5000),
    priority: z.enum(NOTICE_PRIORITIES).optional().default('NORMAL'),
    targetType: z.enum(NOTICE_TARGET_TYPES).optional().default('ALL'),
    targetGradeId: z.string().uuid().optional(),
    targetClassStreamId: z.string().uuid().optional(),
    targetStudentId: z.string().uuid().optional(),
    expiresAt: z.string().datetime({ offset: true }).optional(),
    status: z.enum(NOTICE_STATUSES).optional().default('DRAFT'),
}).refine((data) => {
    if (data.targetType === 'GRADE' && !data.targetGradeId) return false;
    if (data.targetType === 'CLASS_STREAM' && !data.targetClassStreamId) return false;
    if (data.targetType === 'STUDENT' && !data.targetStudentId) return false;
    return true;
}, {
    message: 'Target type requires the corresponding target ID.',
});

export const updateNoticeSchema = z.object({
    title: z.string().trim().min(2).max(255).optional(),
    body: z.string().trim().min(2).max(5000).optional(),
    priority: z.enum(NOTICE_PRIORITIES).optional(),
    expiresAt: z.string().datetime({ offset: true }).optional(),
    status: z.enum(NOTICE_STATUSES).optional(),
});

export const listNoticesQuerySchema = z.object({
    status: z.enum(NOTICE_STATUSES).optional(),
    priority: z.enum(NOTICE_PRIORITIES).optional(),
    targetType: z.enum(NOTICE_TARGET_TYPES).optional(),
    search: z.string().trim().optional(),
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(20),
});

export type CreateNoticeInput = z.infer<typeof createNoticeSchema>;
export type UpdateNoticeInput = z.infer<typeof updateNoticeSchema>;
export type ListNoticesQuery = z.infer<typeof listNoticesQuerySchema>;