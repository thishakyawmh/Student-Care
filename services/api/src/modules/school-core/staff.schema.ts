import { z } from 'zod';

export const STAFF_ROLES = [
  'Section Head',
  'Department Head',
  'Class Teacher',
  'Subject Teacher',
  'Assistant Teacher',
] as const;

export const STAFF_STATUSES = ['ACTIVE', 'ON_LEAVE', 'INACTIVE'] as const;

export const listStaffQuerySchema = z.object({
  search: z.string().trim().optional(),
  role: z.enum(STAFF_ROLES).optional(),
  status: z.enum(STAFF_STATUSES).optional(),
});

export const createStaffSchema = z.object({
  name: z.string().trim().min(2).max(150),
  email: z.string().trim().email(),
  phone: z.string().trim().min(5).max(30).optional(),
  designation: z.string().trim().max(100).optional(),
  role: z.enum(STAFF_ROLES),
  status: z.enum(STAFF_STATUSES).optional().default('ACTIVE'),
  subjects: z.array(z.string().trim().min(1)).optional().default([]),
});

export const updateStaffSchema = z.object({
  name: z.string().trim().min(2).max(150).optional(),
  email: z.string().trim().email().optional(),
  phone: z.string().trim().min(5).max(30).optional(),
  designation: z.string().trim().max(100).optional(),
  status: z.enum(STAFF_STATUSES).optional(),
  subjects: z.array(z.string().trim().min(1)).optional(),
});

export const updateStaffRoleSchema = z.object({
  role: z.enum(STAFF_ROLES),
});

export type ListStaffQuery = z.infer<typeof listStaffQuerySchema>;
export type CreateStaffInput = z.infer<typeof createStaffSchema>;
export type UpdateStaffInput = z.infer<typeof updateStaffSchema>;
export type UpdateStaffRoleInput = z.infer<typeof updateStaffRoleSchema>;
