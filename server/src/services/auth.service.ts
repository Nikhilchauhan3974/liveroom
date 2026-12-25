import jwt from 'jsonwebtoken';
import { User, type UserRole, type UserDocument } from '../models/user.model';
import { AppError } from '../utils/appError';
import { env } from '../config/env';

/**
 * The auth "contract": what the client gets back after login/signup,
 * and the cookie we use to carry the JWT between requests.
 */
export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export const AUTH_COOKIE_NAME = 'auth_token';

/**
 * Cookie lifetime. We intentionally keep it a constant instead of reading
 * JWT_EXPIRES_IN so a typo in the env file can't create a mismatch where
 * the cookie outlives (or dies before) the token inside it.
 */
export const AUTH_COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days, same as JWT_EXPIRES_IN

export function authCookieOptions(secure: boolean): ResponseCookieLike {
  return {
    httpOnly: true, // browser JS can't read it → XSS can't steal the token
    secure, // over HTTPS only — true in production, false on localhost dev
    sameSite: secure ? 'none' : 'lax', // cross-site needs SameSite=None+Secure; localhost dev uses Lax
    maxAge: AUTH_COOKIE_MAX_AGE_MS,
    path: '/', // available on every page, not just /api
  };
}

/** Minimal typing so we don't pull express types into the service layer. */
interface ResponseCookieLike {
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'lax' | 'none';
  maxAge: number;
  path: string;
}

/** Single place that mints JWTs — consistent sub/role/email claims everywhere. */
function signToken(user: UserDocument): string {
  return jwt.sign(
    { sub: user._id.toString(), role: user.role, email: user.email },
    env.JWT_SECRET,
    { expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'] }
  );
}

/** Verify that an account still exists (used by GET /api/auth/me). */
export async function me(userId: string): Promise<AuthUser> {
  const user = await User.findById(userId);
  if (!user) throw AppError.unauthorized('Session no longer valid');
  return { id: user._id.toString(), name: user.name, email: user.email, role: user.role };
}

/** Sign up a new user. */
export async function signup(input: { name: string; email: string; password: string; role: UserRole }): Promise<{ user: AuthUser; token: string }> {
  const email = input.email.toLowerCase();
  const existing = await User.findOne({ email });
  if (existing) {
    throw AppError.conflict('An account with this email already exists');
  }
  // The pre-save hook hashes the password; `user.password` never leaves this layer
  // because it is `select: false`.
  const user = await User.create({ ...input, email });
  const token = signToken(user);
  return { user: { id: user._id.toString(), name: user.name, email: user.email, role: user.role }, token };
}

/** Login with email/password. */
export async function login(input: { email: string; password: string }): Promise<{ user: AuthUser; token: string }> {
  // .select('+password') explicitly opts back into the hidden field —
  // the ONLY place in the codebase that touches the hash.
  const user = await User.findOne({ email: input.email.toLowerCase() }).select('+password');

  // Same error for "no such user" and "wrong password": this prevents
  // attackers from enumerating which emails have accounts.
  if (!user) throw AppError.unauthorized('Invalid email or password');
  const ok = await user.comparePassword(input.password);
  if (!ok) throw AppError.unauthorized('Invalid email or password');

  return { user: { id: user._id.toString(), name: user.name, email: user.email, role: user.role }, token: signToken(user) };
}