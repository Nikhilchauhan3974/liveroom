import { Router } from 'express';
import { authController } from '../controllers/auth.controller';
import { validateBody, signupBody, loginBody } from '../validators/auth.validator';
import { requireAuth } from '../middlewares/auth.middleware';
import { makeLimiter } from '../middlewares/rateLimit.middleware';

/**
 * 10 failed attempts / 15 minutes per IP (successful logins never eat
 * quota — see skipSuccessfulRequests in makeLimiter).
 */
const authLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many attempts — please wait a few minutes and try again.',
});

export const authRouter = Router();

// Pipeline order matters and is worth saying out loud:
//   rate-limit  →  validate  →  authenticate  →  controller
authRouter.post('/signup', authLimiter, validateBody(signupBody), authController.signup);
// `/register` is an alias of `/signup` — same handler, same pipeline.
authRouter.post('/register', authLimiter, validateBody(signupBody), authController.signup);
authRouter.post('/login', authLimiter, validateBody(loginBody), authController.login);

// Logout is intentionally public: it just clears a cookie we may not
// hold; 204 either way makes it idempotent and safe.
authRouter.post('/logout', authController.logout);

authRouter.get('/me', requireAuth, authController.me);

// Echo the user's own verified JWT for the WebSocket/Yjs handshake.
// requireAuth proves possession of the cookie before we hand it back.
authRouter.get('/token', requireAuth, authController.token);
