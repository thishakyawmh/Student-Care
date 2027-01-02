import { z } from 'zod';

const SCHOOL_ID_REGEX = /^[a-z0-9_]{3,53}$/;
const E164_OR_LOCAL_PHONE_REGEX = /^[0-9+\-\s]{7,25}$/;

export const platformLoginSchema = z.object({
  email: z.string().trim().email('Valid email address is required.'),
  password: z.string().min(1, 'Password is required.'),
});

export const schoolLoginSchema = z
  .object({
    schoolId: z
      .string()
      .trim()
      .toLowerCase()
      .regex(SCHOOL_ID_REGEX, 'Invalid schoolId format.')
      .optional(),
    schoolCode: z.string().trim().min(2).max(20).optional(),
    email: z.string().trim().email('Valid email address is required.'),
    password: z.string().min(1, 'Password is required.'),
  })
  .refine((data) => Boolean(data.schoolId || data.schoolCode), {
    message: 'Either schoolId or schoolCode must be provided.',
    path: ['schoolId'],
  });

export const parentRegisterSchema = z
  .object({
    firstName: z.string().trim().min(1).max(120).optional(),
    lastName: z.string().trim().min(1).max(120).optional(),
    fullName: z.string().trim().min(2).max(255).optional(),
    email: z.string().trim().toLowerCase().email('Valid email address is required.'),
    phoneNumber: z
      .string()
      .trim()
      .regex(E164_OR_LOCAL_PHONE_REGEX, 'Invalid phone number format.')
      .optional(),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters long.')
      .max(128, 'Password must not exceed 128 characters.'),
  })
  .refine(
    (data) => Boolean(data.fullName || (data.firstName && data.lastName)),
    {
      message: 'First name and last name (or full name) are required.',
      path: ['firstName'],
    }
  );

export const parentVerifyEmailSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email address is required.'),
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit verification code.'),
});

export const parentEmailOnlySchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email address is required.'),
});

export const parentResetPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email address is required.'),
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit verification code.'),
  newPassword: z
    .string()
    .min(8, 'Password must be at least 8 characters long.')
    .max(128, 'Password must not exceed 128 characters.'),
});

export const parentLoginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email address is required.'),
  password: z.string().min(1, 'Password is required.'),
});

export const refreshTokenSchema = z.object({
  refreshToken: z.string().trim().min(1, 'Refresh token is required.'),
});

export const logoutSchema = z.object({
  refreshToken: z.string().trim().min(1).optional(),
});

export const activateAccountSchema = z.object({
  schoolId: z
    .string()
    .trim()
    .toLowerCase()
    .regex(SCHOOL_ID_REGEX, 'Invalid schoolId format.'),
  token: z.string().trim().min(16, 'Invalid activation token.'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters long.')
    .max(128, 'Password must not exceed 128 characters.'),
  fullName: z.string().trim().min(2).max(255).optional(),
});

export type PlatformLoginInput = z.infer<typeof platformLoginSchema>;
export type SchoolLoginInput = z.infer<typeof schoolLoginSchema>;
export type ParentRegisterInput = z.infer<typeof parentRegisterSchema>;
export type ParentVerifyEmailInput = z.infer<typeof parentVerifyEmailSchema>;
export type ParentEmailOnlyInput = z.infer<typeof parentEmailOnlySchema>;
export type ParentResetPasswordInput = z.infer<typeof parentResetPasswordSchema>;
export type ParentLoginInput = z.infer<typeof parentLoginSchema>;
export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>;
export type LogoutInput = z.infer<typeof logoutSchema>;
export type ActivateAccountInput = z.infer<typeof activateAccountSchema>;

/**
 * Validates an unknown payload against a Zod schema and throws a structured 400 error on failure.
 */
export function parseWithSchema<TOutput, TInput = TOutput>(
  schema: z.ZodType<TOutput, z.ZodTypeDef, TInput>,
  payload: unknown
): TOutput {
  const result = schema.safeParse(payload);
  if (!result.success) {
    const err = new Error('Request validation failed.') as Error & {
      statusCode: number;
      code: string;
      details: unknown;
    };
    err.statusCode = 400;
    err.code = 'VALIDATION_ERROR';
    err.details = result.error.flatten();
    throw err;
  }
  return result.data;
}

