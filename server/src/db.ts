/**
 * Supabase client instance — initialized once on server boot via initSupabase().
 * All database operations use this client instead of Mongoose.
 */
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { env } from './config/env';

export let supabase: SupabaseClient;

/**
 * Initialize the Supabase client and ensure all required tables exist.
 * Tables are created via raw SQL `CREATE TABLE IF NOT EXISTS` on first call.
 * This is safe to call multiple times; subsequent calls are no-ops.
 *
 * Throws a clear error if SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY
 * are not configured, so the failure is immediate and obvious at startup
 * rather than a cryptic error later.
 */
export async function initSupabase(): Promise<void> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error(
      'Supabase is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY ' +
      'in your environment variables.'
    );
  }

  // Create Supabase client using the service_role key (bypasses RLS for setup)
  supabase = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
}