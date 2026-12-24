import type { UserRole } from '../models/user.model';

/**
 * Who the server knows the caller to be, after JWT verification.
 *
 * Deliberately small: `id` + `role`. Anything richer (name, etc.) comes
 * from a fresh database read, so a stale cookie can't carry stale data.
 */
export interface AuthPrincipal {
  id: string;
  role: UserRole;
}
