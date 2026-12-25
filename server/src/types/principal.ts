import type { UserRole } from '../models/user.model';

/**
 * Who the server knows the caller to be, after JWT verification.
 *
 * Deliberately small: `id` + `role` + `email`. The email claim lets
 * participation checks match `allowedEmails` lists without a DB round-trip
 * on the hot path; anything richer (name, etc.) comes from a fresh
 * database read, so a stale cookie can't carry stale data.
 */
export interface AuthPrincipal {
  id: string;
  role: UserRole;
  email: string;
}
