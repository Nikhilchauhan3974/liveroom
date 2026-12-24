import type { Request, Response, NextFunction } from 'express';
import type { z } from 'zod';

/**
 * Request-part validators, mirroring validateBody in auth.validator.ts.
 *
 * Each middleware parses ONE part of the request with a plain Zod schema,
 * replaces that part with the parsed + transformed data on success, and
 * forwards the ZodError on failure — the central error handler turns it
 * into a 400 with per-field messages.
 *
 *   validateParams(roomParam)    → req.params  (e.g. { roomId })
 *   validateQuery(messagesQuery) → req.query   (coerced limit/before)
 *
 * Why separate middlewares and not one generic? Express's req.params is
 * typed as ParamsDictionary and req.query as ParsedQs, so each needs its
 * own cast at the write-back point; the parse logic is identical.
 */

export function validateBody(schema: z.ZodType) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body);
    if (!result.success) return next(result.error);
    req.body = result.data;
    next();
  };
}

export function validateParams(schema: z.ZodType) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.params);
    if (!result.success) return next(result.error);
    req.params = result.data as typeof req.params;
    next();
  };
}

export function validateQuery(schema: z.ZodType) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.query);
    if (!result.success) return next(result.error);
    Object.assign(req.query, result.data as typeof req.query);
    next();
  };
}
