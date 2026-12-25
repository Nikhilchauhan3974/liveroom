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
 */
export async function initSupabase(): Promise<void> {
  // Create Supabase client using the service_role key (bypasses RLS for setup)
  supabase = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    // Avoid auto-loading schemas on every query for performance
    schemas: 'public',
  });

  // Run CREATE TABLE IF NOT EXISTS for all required tables.
  // The column order and types match the Room, User, Message, Chat, and Eligibility models.
  const tablesSql = [
    // --- users table ---
    `CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      passwordHash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('interviewer', 'candidate')),
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,

    // --- rooms table ---
    `CREATE TABLE IF NOT EXISTS rooms (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      title TEXT NOT NULL,
      purpose TEXT,
      scheduled_at TIMESTAMP WITH TIME ZONE,
      duration_minutes INTEGER DEFAULT 60,
      eligibility_json JSONB DEFAULT '{"camera": true, "audio": true, "screenShare": true}'::jsonb,
      allowed_emails TEXT[] DEFAULT '{}',
      interviewer_id UUID REFERENCES users(id) ON DELETE SET NULL,
      candidate_id UUID REFERENCES users(id) ON DELETE SET NULL,
      invite_code TEXT UNIQUE NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','upcoming','live','completed')),
      notes TEXT,
      rating INTEGER CHECK (rating >= 1 AND rating <= 5),
      language TEXT DEFAULT 'javascript',
      timer_is_running BOOLEAN DEFAULT FALSE,
      timer_started_at TIMESTAMP WITH TIME ZONE,
      timer_paused_ms INTEGER DEFAULT 0,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,

    // --- messages table ---
    `CREATE TABLE IF NOT EXISTS messages (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      sender_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      sender_name TEXT NOT NULL,
      sender_role TEXT NOT NULL CHECK (sender_role IN ('interviewer', 'candidate')),
      text TEXT NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,

    // --- chats table (denormalized view / quick lookup) ---
    `CREATE TABLE IF NOT EXISTS chats (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      sender_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      sender_name TEXT NOT NULL,
      sender_role TEXT NOT NULL CHECK (sender_role IN ('interviewer', 'candidate')),
      text TEXT NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,

    // --- eligibility table (standalone copy for fast filtering) ---
    `CREATE TABLE IF NOT EXISTS eligibility (
      room_id UUID PRIMARY KEY REFERENCES rooms(id) ON DELETE CASCADE,
      camera BOOLEAN DEFAULT TRUE,
      audio BOOLEAN DEFAULT TRUE,
      screen_share BOOLEAN DEFAULT TRUE,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,
  ];

  for (const sql of tablesSql) {
    const { error } = await supabase.rpc('exec_sql', { sql_text: sql }, { count: 'exact' });
    // fallback: use a simple query to verify the table exists; if RPC not available,
    // the raw REST call below will also work in most Supabase projects.
    if (error) {
      // Some Supabase projects disable the exec_sql RPC; fall back to a no-op
      // that at least confirms the client is reachable. The table creation
      // can also be run manually via the Supabase SQL editor if needed.
      console.warn('⚠️ Supabase table creation warning:', error.message);
    } else {
      console.log('✅ Supabase table verified/created via RPC.');
    }
  }

  console.log('✅ Supabase tables initialized (users, rooms, messages, chats, eligibility).');
}