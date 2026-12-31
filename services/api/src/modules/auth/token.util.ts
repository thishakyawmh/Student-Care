import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt, { JwtPayload, SignOptions } from 'jsonwebtoken';
import { env } from '../../config/env';
import type { AuthContext, AuthRealm } from '../../middleware/authenticate';

const BCRYPT_SALT_ROUNDS = 12;

export interface RefreshTokenPayload {
  sub: string;
  realm: AuthRealm;
  schoolId?: string;
  jti: string;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
  refreshExpiresAt: Date;
}

/**
 * Hashes a plaintext password using bcrypt.
 */
export function hashPassword(plainText: string): Promise<string> {
  return bcrypt.hash(plainText, BCRYPT_SALT_ROUNDS);
}

/**
 * Compares a plaintext password against a stored bcrypt hash.
 */
export function verifyPassword(plainText: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plainText, hash);
}

/**
 * Signs a short-lived JWT access token containing the verified AuthContext claims.
 */
export function signAccessToken(context: AuthContext): string {
  const payload: AuthContext = {
    sub: context.sub,
    realm: context.realm,
    role: context.role,
    permissions: context.permissions,
    ...(context.schoolId ? { schoolId: context.schoolId } : {}),
    ...(context.email ? { email: context.email } : {}),
  };

  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'],
  });
}

/**
 * Signs a refresh JWT token used to rotate access tokens cleanly.
 */
export function signRefreshToken(
  input: Pick<RefreshTokenPayload, 'sub' | 'realm' | 'schoolId'>
): { token: string; payload: RefreshTokenPayload } {
  const payload: RefreshTokenPayload = {
    sub: input.sub,
    realm: input.realm,
    ...(input.schoolId ? { schoolId: input.schoolId } : {}),
    jti: crypto.randomUUID(),
  };

  const token = jwt.sign(payload, env.REFRESH_TOKEN_SECRET, {
    expiresIn: env.REFRESH_TOKEN_EXPIRES_IN as SignOptions['expiresIn'],
  });

  return { token, payload };
}

/**
 * Verifies a refresh JWT and validates required claims (`sub`, `realm`, `jti`).
 */
export function verifyRefreshToken(token: string): RefreshTokenPayload {
  try {
    const decoded = jwt.verify(token, env.REFRESH_TOKEN_SECRET) as JwtPayload;
    if (
      !decoded ||
      typeof decoded.sub !== 'string' ||
      typeof decoded.realm !== 'string' ||
      typeof decoded.jti !== 'string' ||
      !['PLATFORM', 'SCHOOL', 'PARENT'].includes(decoded.realm)
    ) {
      throw new Error('Missing required refresh token claims.');
    }

    return {
      sub: decoded.sub,
      realm: decoded.realm as AuthRealm,
      schoolId: typeof decoded.schoolId === 'string' ? decoded.schoolId : undefined,
      jti: decoded.jti,
    };
  } catch (err: unknown) {
    const isExpired = err instanceof jwt.TokenExpiredError;
    const authErr = new Error(
      isExpired ? 'Refresh token has expired.' : 'Invalid refresh token.'
    ) as Error & { statusCode: number; code: string };
    authErr.statusCode = 401;
    authErr.code = isExpired ? 'REFRESH_TOKEN_EXPIRED' : 'INVALID_REFRESH_TOKEN';
    throw authErr;
  }
}

/**
 * Computes a deterministic SHA-256 hex digest for securely storing opaque or refresh tokens.
 */
export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

/**
 * Generates a cryptographically secure random hex token (e.g., for invitations/activations).
 */
export function generateOpaqueToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString('hex');
}

/**
 * Converts a duration string (`1d`, `12h`, `30m`, `60s`, or numeric seconds) into a future Date.
 */
export function computeDurationExpiryDate(duration: string, now = new Date()): Date {
  const trimmed = duration.trim();
  const match = trimmed.match(/^(\d+)\s*([smhd])?$/i);
  if (!match) {
    // Safe 7-day fallback if custom duration format is provided
    return new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  }

  const amount = Number(match[1]);
  const unit = (match[2] ?? 's').toLowerCase();
  const multipliers: Record<string, number> = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };

  return new Date(now.getTime() + amount * multipliers[unit]);
}

