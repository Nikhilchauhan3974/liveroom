import { Router } from 'express';
import mongoose from 'mongoose';

export const healthRouter = Router();

/**
 * Render and CI use this to check liveness.
 * Returns 503 when Mongo is not connected so a dead database
 * surfaces as a real failure instead of a fake "ok".
 */
healthRouter.get('/', (_req, res) => {
  const connected = mongoose.connection.readyState === 1; // 1 = connected
  res.status(connected ? 200 : 503).json({
    status: connected ? 'ok' : 'degraded',
    uptimeSec: Math.round(process.uptime()),
    mongo: connected ? 'connected' : 'disconnected',
    timestamp: new Date().toISOString(),
  });
});
