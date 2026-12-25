// Supabase PostgreSQL schema for LiveRoom rooms.
// Tables are auto-created on server boot via initSupabase() in src/db.ts.
// Run the SQL below in the Supabase SQL editor to create the table manually if needed:

/*
create table if not exists public.rooms (
  id uuid default gen_random_uuid() primary key,
  title text not null,
  purpose text,
  scheduled_at timestamptz not null,
  duration_minutes integer not null default 60,
  eligibility jsonb not null default '{"camera": true, "audio": true, "screenShare": true}'::jsonb,
  owner_id uuid references public.users(id) not null,
  candidate_id uuid references public.users(id),
  status text not null default 'pending' check (status in ('pending', 'upcoming', 'live', 'completed')),
  invite_code text unique not null,
  code text,
  language text not null default 'javascript',
  notes text, -- Private interviewer notes (never sent to candidate)
  rating integer check (rating >= 1 and rating <= 5), -- 1-5 private interviewer rating
  timer_is_running boolean not null default false,
  timer_started_at timestamptz,
  timer_paused_ms integer not null default 0,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
*/

/**
 * TypeScript type matching the Supabase public.rooms row.
 * NOTE: This file is reference-only. Actual DB queries use `supabase.from('rooms')`.
 */
export type Room = {
  id: string;
  title: string;
  purpose?: string;
  scheduledAt: string; // ISO timestamp
  durationMinutes: number;
  eligibility: {
    camera: boolean;
    audio: boolean;
    screenShare: boolean;
  };
  allowedEmails: string[];
  ownerId: string; // UUID string referencing users table
  interviewerId: string; // UUID string referencing users table (alias of ownerId for new docs)
  candidateId?: string; // UUID string or null
  participants: string[]; // Array of UUID strings
  startRequestedByCandidate: boolean;
  status: 'pending' | 'upcoming' | 'live' | 'completed';
  code?: string;
  language: string;
  notes?: string; // Private interviewer notes
  rating?: number; // 1-5, private to owner
  inviteCode?: string; // Short 6-char alphanumeric code
  timer: {
    isRunning: boolean;
    startedAt: string | null;
    pausedMs: number;
  };
  createdAt: string;
  updatedAt: string;
};

/**
 * Supabase client instance must be initialized first via initSupabase().
 * All queries below use `supabase.from('rooms')`.
 *
 * Key Supabase-specific notes:
 * - UUIDs are stored as `uuid` type in Postgres; we convert to/from strings in TS.
 * - JSONB columns (eligibility) are stored/ queried as JSON objects.
 * - Row Level Security (RLS) must be configured in Supabase dashboard.
 * - The `initSupabase()` function creates tables via `CREATE TABLE IF NOT EXISTS`.
 */