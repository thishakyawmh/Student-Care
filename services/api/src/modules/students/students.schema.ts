import { z } from 'zod';

export const STUDENT_GENDERS = ['MALE', 'FEMALE'] as const;
export const STUDENT_STATUSES = ['ACTIVE', 'TRANSFERRED', 'SUSPENDED'] as const;

export const listStudentsQuerySchema = z.object({
  search: z.string().trim().optional(),
  gradeId: z.string().uuid().optional(),
  classStreamId: z.string().uuid().optional(),
  status: z.enum(STUDENT_STATUSES).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(1000).optional().default(500),
});

export const createStudentSchema = z.object({
  admissionNo: z.string().trim().min(2).max(50),
  admissionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  mediumOfInstruction: z.string().trim().max(50).optional(),
  name: z.string().trim().min(2).max(150),
  callingName: z.string().trim().max(100).optional(),
  gender: z.enum(STUDENT_GENDERS).optional(),
  dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  birthCertNo: z.string().trim().max(100).optional(),
  nationality: z.string().trim().max(80).optional(),
  religion: z.string().trim().max(80).optional(),
  classStreamId: z.string().uuid().optional(),
  district: z.string().trim().max(100).optional(),
  address: z.string().trim().max(300).optional(),
  temporaryAddress: z.string().trim().max(300).optional(),
  guardianName: z.string().trim().min(2).max(150).optional(),
  guardianPhone: z.string().trim().min(5).max(30).optional(),
  guardianNic: z.string().trim().min(5).max(20).optional(),
  guardianRelation: z.string().trim().min(2).max(50).optional(),
});

export const updateStudentSchema = z.object({
  name: z.string().trim().min(2).max(150).optional(),
  admissionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  mediumOfInstruction: z.string().trim().max(50).optional(),
  callingName: z.string().trim().max(100).optional(),
  gender: z.enum(STUDENT_GENDERS).optional(),
  dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  birthCertNo: z.string().trim().max(100).optional(),
  nationality: z.string().trim().max(80).optional(),
  religion: z.string().trim().max(80).optional(),
  classStreamId: z.string().uuid().optional(),
  district: z.string().trim().max(100).optional(),
  address: z.string().trim().max(300).optional(),
  temporaryAddress: z.string().trim().max(300).optional(),
  status: z.enum(STUDENT_STATUSES).optional(),
});

export const enrolStudentSchema = z.object({
  classStreamId: z.string().uuid(),
});

export type ListStudentsQuery = z.infer<typeof listStudentsQuerySchema>;
export type CreateStudentInput = z.infer<typeof createStudentSchema>;
export type UpdateStudentInput = z.infer<typeof updateStudentSchema>;
export type EnrolStudentInput = z.infer<typeof enrolStudentSchema>;
