import { Request, Response, NextFunction } from 'express';
import jwt, { JwtPayload } from 'jsonwebtoken';
import { env } from '../config/env';

export type AuthRealm = 'PLATFORM' | 'SCHOOL' | 'PARENT';

export interface AuthContext {
  sub: string;
  realm: AuthRealm;
  role: string;
  schoolId?: string;
  permissions: string[];
  email?: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

function createAuthError(statusCode: number, code: string, message: string): Error & {
  statusCode: number;
  code: string;
} {
  const err = new Error(message) as Error & { statusCode: number; code: string };
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

/**
 * Verifies the Bearer JWT on incoming requests and populates `req.auth`.
 * Rejects missing, malformed, or expired tokens with HTTP 401.
 */
export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next(createAuthError(401, 'UNAUTHORIZED', 'Missing or invalid Authorization Bearer header.'));
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    next(createAuthError(401, 'UNAUTHORIZED', 'Empty Bearer token provided.'));
    return;
  }

  try {
    const decoded = jwt.verify(token, env.JWT_SECRET) as JwtPayload;
    if (!decoded || typeof decoded.sub !== 'string' || typeof decoded.realm !== 'string') {
      next(createAuthError(401, 'INVALID_TOKEN', 'Token payload is missing required claims.'));
      return;
    }

    if (!['PLATFORM', 'SCHOOL', 'PARENT'].includes(decoded.realm)) {
      next(createAuthError(401, 'INVALID_TOKEN', 'Unrecognized authentication realm.'));
      return;
    }

    req.auth = {
      sub: decoded.sub,
      realm: decoded.realm as AuthRealm,
      role: typeof decoded.role === 'string' ? decoded.role : '',
      schoolId: typeof decoded.schoolId === 'string' ? decoded.schoolId : undefined,
      permissions: Array.isArray(decoded.permissions)
        ? decoded.permissions.filter((p): p is string => typeof p === 'string')
        : [],
      email: typeof decoded.email === 'string' ? decoded.email : undefined,
    };

    next();
  } catch (err: unknown) {
    const isExpired = err instanceof jwt.TokenExpiredError;
    next(
      createAuthError(
        401,
        isExpired ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN',
        isExpired ? 'Access token has expired.' : 'Invalid authentication token.'
      )
    );
  }
}

