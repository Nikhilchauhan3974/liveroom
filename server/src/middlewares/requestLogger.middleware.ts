import pino from 'pino';
import pinoHttp from 'pino-http';
import { env } from '../config/env';

/**
 * Structured JSON logging (pino) — the quality bar, and what you'll
 * want when grepping Render's logs in production.
 *
 * `requestLogger` decorates every HTTP request line with method, path,
 * status, duration and a request id you can use to trace one request
 * through the app.
 */
export const logger = pino({
  level: env.NODE_ENV === 'production' ? 'info' : 'debug',
});

export const requestLogger = pinoHttp({
  logger,
  // Don't log the health check — Render pings it every 30s and it would
  // drown real signals.
  autoLogging: {
    ignore: (req) => {
      const url = req.url ?? '';
      return url.startsWith('/api/health') || url.startsWith('/health');
    },
  },
});
