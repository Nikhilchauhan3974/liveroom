import { Router } from 'express';
import { supabase } from '../db';

export const healthRouter = Router();

/**
 * Liveness + database status.
 * Render's cheap probe is `GET /health` (plain "ok", no DB); this richer
 * endpoint is what the UI's status dot and smoke tests consume.
 * Returns 503 when Supabase is not reachable.
 */
healthRouter.get('/', async (_req, res) => {
  try {
    const start = Date.now();
    const { error } = await supabase.from('users').select('id', { count: 'exact', head: true }).limit(1);
    const connected = !error;
    
    res.status(connected ? 200 : 503).json({
      status: 'ok',
      supabase: connected ? 'connected' : 'disconnected',
      latencyMs: Date.now() - start,
      uptimeSec: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    res.status(503).json({
      status: 'error',
      supabase: 'disconnected',
      error: err instanceof Error ? err.message : 'Unknown error',
      uptimeSec: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  }
});
