import type { Request, Response, NextFunction } from 'express';
import { env } from '../config/env';
import * as authService from '../services/auth.service';
import { AUTH_COOKIE_NAME, authCookieOptions } from '../services/auth.service';
import type { SignupInput, LoginInput } from '../validators/auth.validator';

/**
 * Controllers stay thin: parse nothing, decide nothing.
 * They translate HTTP → service call → HTTP response.
 */
export const authController = {
  async signup(req: Request, res: Response, next: NextFunction) {
    try {
      const { user, token } = await authService.signup(req.body as SignupInput);
      // Establish the session immediately: the signup response sets the
      // same httpOnly cookie login does, so "create account" lands you
      // straight in the app instead of being bounced back to /login.
      res.status(201);
      res.cookie(AUTH_COOKIE_NAME, token, authCookieOptions(env.NODE_ENV === 'production'));
      res.json({ user });
    } catch (err) {
      next(err);
    }
  },

  async login(req: Request, res: Response, next: NextFunction) {
    try {
      const { user, token } = await authService.login(req.body as LoginInput);
      // httpOnly cookie: the SPA never needs to know the token exists.
      res.cookie(AUTH_COOKIE_NAME, token, authCookieOptions(env.NODE_ENV === 'production'));
      res.json({ user });
    } catch (err) {
      next(err);
    }
  },

  /**
   * Statelessness trade-off: a JWT can't be revoked without extra state
   * (a token denylist / refresh rotation). For this product's scope,
   * "logout" = clear the cookie; the 7-day token dies when its expiry
   * passes. If we ever need instant revocation, we add a per-user
   * `sessions` collection the auth middleware checks.
   */
  logout(_req: Request, res: Response) {
    res.clearCookie(AUTH_COOKIE_NAME, {
      ...authCookieOptions(env.NODE_ENV === 'production'),
      maxAge: undefined, // clearCookie only needs name + path + attrs
    });
    res.status(204).end();
  },

  /**
   * GET /api/auth/token — echo the user's own JWT back as JSON.
   *
   * Why does this exist when the cookie is httpOnly? The WebSocket layer
   * (Socket.IO / Yjs) can't use the cookie's Set-Cookie flow to bootstrap
   * a handshake in all browsers, so the Yjs provider passes the token
   * explicitly. The user is ALREADY authenticated (requireAuth ran), so
   * we're just returning their own verified token — no privilege gained.
   */
  token(req: Request, res: Response) {
    // req.user was produced by verifying the very cookie we echo back.
    res.json({ token: req.cookies![AUTH_COOKIE_NAME] });
  },

  async me(req: Request, res: Response, next: NextFunction) {
    try {
      // requireAuth already verified the JWT; this re-checks the account
      // still exists (deleted account → 401 → client redirects to /login).
      const user = await authService.me(req.user!.id);
      res.json({ user });
    } catch (err) {
      next(err);
    }
  },
};
