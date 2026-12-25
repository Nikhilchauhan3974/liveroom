import type { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import type { IncomingMessage } from 'http';
import { env } from '../config/env';
import { AUTH_COOKIE_NAME } from '../services/auth.service';
import type { AuthPrincipal } from '../types/principal';
import type { UserRole } from '../models/user.model';

/**
 * Socket.IO handshake authentication.
 *
 * The WebSocket upgrade request carries cookies exactly like a normal
 * HTTP request (same origin!), so we verify the same httpOnly JWT here.
 * If it fails we never upgrade — the client gets "unauthorized" from
 * socket.io-client and can redirect to /login.
 *
 * Phases 3–5 attach room-scoped events here; every one of them reads
 * `socket.data.user` and checks room-level permissions before acting.
 */

/** Parse the raw Cookie header — tiny, keeps the dep list honest. */
function parseCookies(req: IncomingMessage): Record<string, string> {
  const raw = req.headers.cookie;
  if (!raw) return {};
  const out: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function initSocket(io: Server) {
  io.use((socket, next) => {
    // 1) Prefer the httpOnly cookie (the normal path — browser attaches it
    //    to the WebSocket upgrade automatically).
    // 2) Fall back to socket.handshake.auth.token: the Yjs provider and
    //    reconnect logic pass the JWT explicitly (fetched once from
    //    GET /api/auth/token). Same secret, same claims — one auth path,
    //    two transport options.
    const cookieToken = parseCookies(socket.request)[AUTH_COOKIE_NAME];
    const explicitToken = socket.handshake.auth?.token;
    const token = cookieToken ?? (typeof explicitToken === 'string' ? explicitToken : undefined);
    if (!token) return next(new Error('unauthorized: missing auth cookie'));

    let payload: jwt.JwtPayload;
    try {
      const verified = jwt.verify(token, env.JWT_SECRET);
      if (typeof verified === 'string') throw new Error('unexpected string payload');
      payload = verified;
    } catch {
      return next(new Error('unauthorized: invalid token'));
    }

    socket.data.user = {
      id: payload.sub as string,
      role: payload.role as UserRole,
      email: typeof payload.email === 'string' ? payload.email : '',
    } satisfies AuthPrincipal;
    next();
  });

  io.on('connection', (socket) => {
    console.log(`🔌 Socket connected: ${socket.id} (user ${socket.data.user?.id})`);
    socket.on('disconnect', (reason) => {
      console.log(`🔌 Socket disconnected (${reason}): ${socket.id}`);
    });
  });
}
