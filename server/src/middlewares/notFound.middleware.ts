import type { Request, Response, NextFunction } from 'express';

/** Catch-all for unknown routes — must be registered after all routers. */
export function notFoundHandler(_req: Request, res: Response, _next: NextFunction) {
  res.status(404).json({ message: 'Route not found' });
}
