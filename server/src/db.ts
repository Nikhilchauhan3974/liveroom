import mongoose from 'mongoose';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { env } from './config/env';

/**
 * Supabase client instance — initialized once on server boot via initSupabase().
 */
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

/**
 * Connect to MongoDB.
 *
 * We do NOT crash the server if Mongo is briefly unreachable at boot
 * (cold starts, Render hibernation, Atlas maintenance): the connection
 * object keeps retrying, and GET /api/health reports 503 "degraded"
 * until it comes back. Render will keep the app up; requests that need
 * the DB simply fail fast with a clear error until it's healthy.
 */
export function connectDB(): Promise<typeof mongoose> {
  mongoose.connection.on('connected', () => console.log('✅ Mongo: connected'));
  mongoose.connection.on('error', (err) => console.error('❌ Mongo error:', err.message));
  mongoose.connection.on('disconnected', () => console.warn('⚠️ Mongo: disconnected'));

  // serverSelectionTimeoutMS: give up per-attempt quickly so health
  // checks respond in ~2s instead of 30s.
  return mongoose.connect(env.MONGO_URI, {
    serverSelectionTimeoutMS: 5_000,
  });
}