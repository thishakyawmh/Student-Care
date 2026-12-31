import { NextFunction, Request, Response } from 'express';
import type { ApiResponse, PaginationMeta } from '@student-care/shared-types';

/**
 * Wraps an async Express route handler and forwards rejected promises to `next(err)`.
 */
export function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    void handler(req, res, next).catch(next);
  };
}

/**
 * Sends a standardized `ApiResponse<T>` JSON payload.
 */
export function sendSuccess<T>(
  res: Response,
  statusCode: number,
  data: T,
  message?: string,
  meta?: PaginationMeta
): void {
  const payload: ApiResponse<T> = {
    success: true,
    ...(message ? { message } : {}),
    data,
    ...(meta ? { meta } : {}),
    timestamp: new Date().toISOString(),
  };
  res.status(statusCode).json(payload);
}

/**
 * Builds an Error carrying HTTP `statusCode` and application `code` for `errorHandler`.
 */
export function createHttpError(
  statusCode: number,
  code: string,
  message: string
): Error & { statusCode: number; code: string } {
  const err = new Error(message) as Error & { statusCode: number; code: string };
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

