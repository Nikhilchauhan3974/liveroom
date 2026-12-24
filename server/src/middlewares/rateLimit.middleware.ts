import { rateLimit } from 'express-rate-limit';
import type { RequestHandler } from 'express';

export interface LimiterOptions {
  windowMs: number;
  max: number;
  message: string;
  /** Count only failed requests (e.g. wrong passwords). Default true. */
  skipSuccessfulRequests?: boolean;
}

/**
 * Reusable rate limiter factory (the quality bar: "rate limiting" on every
 * sensitive endpoint).
 *
 * `standardHeaders: 'draft-7'` sends `RateLimit-*` headers instead of the
 * old `X-RateLimit-*`, which clients can read to back off politely.
 *
 * Note for Phase 6 (Nginx): behind a proxy you must set
 * `app.set('trust proxy', 1)` in the server config so the limiter reads
 * X-Forwarded-For instead of the proxy's IP — otherwise every user
 * shares one bucket.
 */
export function makeLimiter({ windowMs, max, message, skipSuccessfulRequests = true }: LimiterOptions): RequestHandler {
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests,
    message: { message },
  });
}
