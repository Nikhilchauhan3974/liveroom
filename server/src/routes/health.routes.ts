import { Router } from 'express';
import mongoose from 'mongoose';

export const healthRouter = Router();

/**
 * Liveness + database status.
 * Render's cheap probe is `GET /health` (plain "ok", no DB); this richer
 * endpoint is what the UI's status dot and smoke tests consume.
 * Returns 503 when Mongo is not connected so a dead database
 * surfaces as a real failure instead of a fake "ok".
 */
healthRouter.get('/', (_req, res) => {
  const connected = mongoose.connection.readyState === 1; // 1 = connected
  res.status(connected ? 200 : 503).json({
    status: 'ok',
    mongo: connected ? 'connected' : 'disconnected',
    uptimeSec: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});
