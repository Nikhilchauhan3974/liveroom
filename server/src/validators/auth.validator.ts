import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';

/**
 * Input validation with Zod.
 *
 * `validateBody(schema)` is middleware: on success it REPLACES req.body with
 * the parsed + cleaned data (trimmed, lowercased email, ...), on failure it
 * forwards the ZodError — which the central error handler turns into a
 * 400 with per-field messages.
 */
export const signupBody = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80, 'Name is too long'),
  email: z.email('Enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128, 'Password is too long'),
  role: z.enum(['interviewer', 'candidate'], 'Pick a role'),
});

export const loginBody = z.object({
  email: z.email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

export type SignupInput = z.infer<typeof signupBody>;
export type LoginInput = z.infer<typeof loginBody>;

export function validateBody(schema: z.ZodType) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body);
    if (!result.success) return next(result.error);
    req.body = result.data;
    next();
  };
}
