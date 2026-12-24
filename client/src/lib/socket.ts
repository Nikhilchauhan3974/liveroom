import { io, type Socket } from 'socket.io-client';
import { VITE_API_URL } from './apiConfig';

/**
 * The ONE Socket.IO connection per browser tab.
 *
 * - `withCredentials: true` makes the browser attach the httpOnly
 *   `auth_token` cookie to the WebSocket upgrade request, so the server's
 *   handshake auth (server/src/socket/socket.ts) can verify it. Same
 *   mechanism as the REST cookie, one identity source.
 * - No explicit URL: in dev the browser is on :5173 and Vite proxies
 *   /socket.io to the Express server (see vite.config.ts), in prod it's
 *   same-origin — either way "the current origin" is the right target.
 * - Auto-reconnect is on by default (exponential backoff). Everything that
 *   depends on a live socket (Yjs provider, presence) listens to the
 *   'connect'/'disconnect' events and rebuilds on top of them.
 */
let socket: Socket | null = null;

export function getSocket(): Socket {
  if (!socket) {
    socket = io(
      VITE_API_URL || undefined,
      {
        withCredentials: true,
        transports: ['websocket', 'polling'], // prefer WS, fall back to polling
        reconnection: true,
        reconnectionDelay: 1_000,
        reconnectionDelayMax: 5_000,
      },
    );
  }
  return socket;
}

export function disposeSocket(): void {
  socket?.disconnect();
  socket = null;
}
