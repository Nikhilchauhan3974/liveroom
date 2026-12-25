import { createApp } from './app';
import { initSupabase, supabase } from './db';
import { env } from './config/env';

/**
 * Process entry point.
 * 1. Initialize Supabase and create required tables.
 * 2. Start HTTP + Socket.IO on one port (single origin → no CORS pain).
 * 3. Gracefully shut everything down on SIGINT/SIGTERM (Render sends SIGTERM).
 */
async function main() {
  // Initialize Supabase and create tables on first startup
  await initSupabase().catch((err: unknown) => {
    console.error('❌ Supabase initialization failed:', err instanceof Error ? err.message : err);
  });

  const { server } = createApp();

  server.listen(env.PORT, () => {
    console.log(`🚀 LiveRoom server listening on :${env.PORT} (${env.NODE_ENV})`);
  });

  process.on('SIGINT', () => {
    console.log('\nSIGINT received — shutting down…');
    server.close(() => process.exit(0));
  });
  process.on('SIGTERM', () => {
    console.log('\nSIGTERM received — shutting down…');
    server.close(() => process.exit(0));
  });
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});