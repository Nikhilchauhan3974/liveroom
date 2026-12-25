import jwt from 'jsonwebtoken';
import { UserRole } from '../models/user.model';
import { AppError } from '../utils/appError';
import { supabase } from '../db';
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
function signToken(userId: string, role: UserRole, email: string): string {
  return jwt.sign(
    { sub: userId, role, email },
    env.JWT_SECRET,
    { expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'] }
  );
}

/** Verify that an account still exists (used by GET /api/auth/me). */
export async function me(userId: string): Promise<AuthUser> {
  // Use Supabase to check if user exists
  const { data: user, error } = await supabase
    .from('users')
    .select('id, name, email, role')
    .eq('id', userId)
    .single();

  if (error || !user) throw AppError.unauthorized('Session no longer valid');
  return { id: user.id, name: user.name, email: user.email, role: user.role as UserRole };
}

/** Sign up a new user. */
export async function signup(input: { name: string; email: string; password: string; role: UserRole }): Promise<{ user: AuthUser; token: string }> {
  const email = input.email.toLowerCase();

  // Check if user already exists
  const { data: existing, error: existingError } = await supabase
    .from('users')
    .select('id')
    .eq('email', email)
    .single();

  if (existingError && existingError.code !== 'PGRST116') {
    throw new Error(`Supabase error checking existing user: ${existingError.message}`);
  }
  if (existing) {
    throw AppError.conflict('An account with this email already exists');
  }

  // Hash password - we need to hash it before storing
  const bcrypt = require('bcryptjs');
  const hashedPassword = await bcrypt.hash(input.password, 10);

  // Create user in Supabase
  const { data: newUser, error: createError } = await supabase
    .from('users')
    .insert({
      name: input.name,
      email,
      password_hash: hashedPassword,
      role: input.role,
    })
    .select()
    .single();

  if (createError) throw new Error(`Supabase error creating user: ${createError.message}`);

  const token = signToken(newUser.id, newUser.role as UserRole, newUser.email);
  return { user: { id: newUser.id, name: newUser.name, email: newUser.email, role: newUser.role as UserRole }, token };
}

/** Login with email/password. */
export async function login(input: { email: string; password: string }): Promise<{ user: AuthUser; token: string }> {
  const email = input.email.toLowerCase();

  // Get user from Supabase
  const { data: user, error: userError } = await supabase
    .from('users')
    .select('id, name, email, password_hash, role')
    .eq('email', email)
    .single();

  if (userError) throw AppError.unauthorized('Invalid email or password');

  // Compare password using bcrypt
  const bcrypt = require('bcryptjs');
  const ok = await bcrypt.compare(input.password, user.password_hash);
  if (!ok) throw AppError.unauthorized('Invalid email or password');

  const token = signToken(user.id, user.role as UserRole, user.email);
  return { user: { id: user.id, name: user.name, email: user.email, role: user.role as UserRole }, token: signToken(user.id, user.role as UserRole, user.email) };
}