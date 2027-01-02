import { NextFunction, Request, Response, Router } from 'express';
import type { ApiResponse } from '@student-care/shared-types';
import { authenticate } from '../../middleware/authenticate';
import {
  activateAccountSchema,
  logoutSchema,
  parentEmailOnlySchema,
  parentLoginSchema,
  parentRegisterSchema,
  parentResetPasswordSchema,
  parentVerifyEmailSchema,
  parseWithSchema,
  platformLoginSchema,
  refreshTokenSchema,
  schoolLoginSchema,
} from '../../modules/auth/auth.schema';
import { activateInvitedAdmin } from '../../modules/auth/activation.service';
import {
  confirmParentPasswordReset,
  loginParent,
  loginPlatformAdmin,
  loginSchoolStaff,
  logoutSession,
  refreshAccessToken,
  registerParent,
  requestParentPasswordReset,
  resendParentVerificationCode,
  verifyParentEmail,
} from '../../modules/auth/auth.service';

export const authRouter = Router();

function sendSuccess<T>(res: Response, statusCode: number, data: T, message?: string): void {
  const payload: ApiResponse<T> = {
    success: true,
    ...(message ? { message } : {}),
    data,
    timestamp: new Date().toISOString(),
  };
  res.status(statusCode).json(payload);
}

function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    void handler(req, res, next).catch(next);
  };
}

authRouter.post(
  '/platform/login',
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(platformLoginSchema, req.body);
    const session = await loginPlatformAdmin(input);
    sendSuccess(res, 200, session, 'Platform login successful.');
  })
);

authRouter.post(
  '/school/login',
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(schoolLoginSchema, req.body);
    const session = await loginSchoolStaff(input);
    sendSuccess(res, 200, session, 'School staff login successful.');
  })
);

authRouter.post(
  '/parent/register',
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(parentRegisterSchema, req.body);
    const session = await registerParent(input);
    sendSuccess(res, 201, session, 'Parent account registered.');
  })
);

authRouter.post(
  '/parent/login',
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(parentLoginSchema, req.body);
    const session = await loginParent(input);
    sendSuccess(res, 200, session, 'Parent login successful.');
  })
);

authRouter.post(
  '/parent/verify-email',
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(parentVerifyEmailSchema, req.body);
    const result = await verifyParentEmail(input);
    sendSuccess(res, 200, result, 'Email verified successfully.');
  })
);

authRouter.post(
  '/parent/resend-code',
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(parentEmailOnlySchema, req.body);
    const result = await resendParentVerificationCode(input);
    sendSuccess(res, 200, result, 'Verification code sent.');
  })
);

authRouter.post(
  '/parent/forgot-password',
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(parentEmailOnlySchema, req.body);
    const result = await requestParentPasswordReset(input);
    sendSuccess(res, 200, result, 'Password reset code sent.');
  })
);

authRouter.post(
  '/parent/reset-password',
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(parentResetPasswordSchema, req.body);
    const result = await confirmParentPasswordReset(input);
    sendSuccess(res, 200, result, 'Password reset successful.');
  })
);

authRouter.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(refreshTokenSchema, req.body);
    const session = await refreshAccessToken(input);
    sendSuccess(res, 200, session, 'Token refreshed.');
  })
);

authRouter.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(logoutSchema, req.body ?? {});
    await logoutSession(input.refreshToken);
    sendSuccess(res, 200, { loggedOut: true }, 'Session revoked.');
  })
);

authRouter.post(
  '/activate',
  asyncHandler(async (req, res) => {
    const input = parseWithSchema(activateAccountSchema, req.body);
    const session = await activateInvitedAdmin(input, {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    sendSuccess(res, 200, session, 'Administrator account activated.');
  })
);

authRouter.get('/me', authenticate, (req: Request, res: Response) => {
  sendSuccess(res, 200, req.auth ?? null);
});

