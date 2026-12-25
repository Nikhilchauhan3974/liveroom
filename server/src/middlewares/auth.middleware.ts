import type { NextFunction, Request, Response, RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { AppError } from '../utils/appError';
import { AUTH_COOKIE_NAME } from '../services/auth.service';
import type { AuthPrincipal } from '../types/principal';
import type { UserRole } from '../models/user.model';

/**
 * Verify the JWT from the httpOnly cookie and attach `req.user`.
 *
 * Why the cookie and not `Authorization: Bearer`?
 * - The browser attaches httpOnly cookies automatically → SPA code never
 *   touches the token (an XSS can't read it).
 * - The cost: the cookie rides along on cross-site requests, which is
 *   exactly what CSRF exploits. We pay that cost three ways:
 *     1. SameSite=Lax blocks cross-site POSTs from sending the cookie.
 *     2. CORS is locked to one origin (env.CORS_ORIGIN) with credentials.
 *     3. Socket.IO's handshake verifies the same cookie.
 *
 * The JWT itself is stateless (sub + role only) so no DB round-trip per
 * request. Room-level checks still re-query the database, which is where
 * real authorization lives.
 */
export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[AUTH_COOKIE_NAME];
  if (!token) return next(AppError.unauthorized());

  let payload: jwt.JwtPayload;
  try {
    const verified = jwt.verify(token, env.JWT_SECRET);
    if (typeof verified === 'string') throw new Error('unexpected string payload');
    payload = verified;
  } catch {
    return next(AppError.unauthorized('Invalid or expired session'));
  }

  const principal: AuthPrincipal = {
    id: payload.sub as string,
    role: payload.role as UserRole,
    email: typeof payload.email === 'string' ? payload.email : '',
  };
  req.user = principal;
  next();
}

/**
 * Role guard. Use AFTER requireAuth:
 *   router.post('/rooms', requireAuth, requireRole('interviewer'), handler)
 */
export function requireRole(...roles: UserRole[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(AppError.unauthorized());
    if (!roles.includes(req.user.role)) {
      return next(AppError.forbidden(`This action requires the role: ${roles.join(' or ')}`));
    }
    next();
  };
}
