import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../utils/appError';
import { env } from '../config/env';

/**
 * Central error handler — every thrown or next(err)'d problem lands here.
 *
 * - AppError  → its statusCode + message (safe to show to the client).
 * - ZodError  → 400 with a flattened list of field problems.
 * - everything else → 500 with a generic message; the real error is logged.
 *
 * In production we never leak the stack trace or raw error to the client.
 */
export function errorMiddleware(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      message: err.message,
      ...(err.details !== undefined ? { details: err.details } : {}),
    });
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      message: 'Validation failed',
      details: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
    });
  }

  console.error('💥 Unhandled error:', err);
  const detail = env.NODE_ENV === 'development' ? (err instanceof Error ? err.message : undefined) : undefined;
  return res.status(500).json({
    message: 'Internal server error',
    ...(detail ? { details: detail } : {}),
  });
}
