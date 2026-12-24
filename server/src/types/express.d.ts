import type { AuthPrincipal } from './principal';

/**
 * Make `req.user` type-safe across the whole app.
 * Merged into Express's Request via global augmentation — every file
 * that imports from 'express' gets the extension automatically.
 */
declare global {
  namespace Express {
    interface Request {
      user?: AuthPrincipal;
    }
  }
}

export {};
