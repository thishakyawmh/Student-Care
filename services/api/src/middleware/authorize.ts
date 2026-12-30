import { Request, Response, NextFunction } from 'express';
import { AuthRealm } from './authenticate';

function createForbiddenError(code: string, message: string): Error & {
  statusCode: number;
  code: string;
} {
  const err = new Error(message) as Error & { statusCode: number; code: string };
  err.statusCode = 403;
  err.code = code;
  return err;
}

function createUnauthorizedError(): Error & { statusCode: number; code: string } {
  const err = new Error('Authentication context missing.') as Error & {
    statusCode: number;
    code: string;
  };
  err.statusCode = 401;
  err.code = 'UNAUTHORIZED';
  return err;
}

/**
 * Restricts route access to one or more authenticated realms ('PLATFORM', 'SCHOOL', 'PARENT').
 */
export function requireRealm(...allowedRealms: AuthRealm[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(createUnauthorizedError());
      return;
    }

    if (!allowedRealms.includes(req.auth.realm)) {
      next(
        createForbiddenError(
          'FORBIDDEN_REALM',
          `Access denied for realm '${req.auth.realm}'.`
        )
      );
      return;
    }

    next();
  };
}

/**
 * Restricts route access to specific role names (e.g., 'SUPER_ADMIN', 'Main Administrator').
 */
export function requireRole(...allowedRoles: string[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(createUnauthorizedError());
      return;
    }

    if (!allowedRoles.includes(req.auth.role)) {
      next(
        createForbiddenError(
          'FORBIDDEN_ROLE',
          `Role '${req.auth.role}' is not permitted to access this resource.`
        )
      );
      return;
    }

    next();
  };
}

/**
 * Enforces granular RBAC permissions stored in `req.auth.permissions`.
 * Users with '*' wildcard permission are permitted.
 */
export function requirePermission(...requiredPermissions: string[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(createUnauthorizedError());
      return;
    }

    const granted = req.auth.permissions;
    if (granted.includes('*')) {
      next();
      return;
    }

    const missing = requiredPermissions.filter((perm) => !granted.includes(perm));
    if (missing.length > 0) {
      next(
        createForbiddenError(
          'FORBIDDEN_PERMISSION',
          `Missing required permission(s): ${missing.join(', ')}.`
        )
      );
      return;
    }

    next();
  };
}

