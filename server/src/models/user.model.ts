// Supabase PostgreSQL schema for LiveRoom users.
// Tables are auto-created on server boot via initSupabase() in src/db.ts.
// Run the SQL below in the Supabase SQL editor to create the table manually if needed:

/*
create table if not exists public.users (
  id uuid default gen_random_uuid() primary key,
  name text not null,
  email text unique not null check (length(email) > 0),
  password_hash text not null,
  role text not null default 'candidate' check (role in ('interviewer', 'candidate')),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
*/

/**
 * UserRole enum type exported for use across the codebase.
 * Matches the Supabase `role` column check constraint.
 */
export type UserRole = 'interviewer' | 'candidate';

/**
 * TypeScript type matching the Supabase public.users row.
 * NOTE: This file is reference-only. Actual DB queries use `supabase.from('users')`.
 */
export type User = {
  id: string;
  name: string;
  email: string;
  passwordHash: string; // bcrypt hash, never plain text
  role: 'interviewer' | 'candidate';
  createdAt: string; // ISO timestamp from Supabase
  updatedAt: string; // ISO timestamp from Supabase
};

/**
 * Supabase client instance must be initialized first via initSupabase().
 * All queries below use `supabase.from('users')`.
 *
 * Auth flow (JWT cookie) remains unchanged — passwords are still bcrypt-hashed
 * and compared on the client/backend before storing the hash in Supabase.
 */