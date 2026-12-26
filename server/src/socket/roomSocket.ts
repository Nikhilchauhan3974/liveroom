import type { Server, Socket } from 'socket.io';
import { supabase } from '../db';
import {
  assertParticipant,
} from '../services/room.service';

/**
 * Room-scoped Socket.IO events — chat, presence, code, WebRTC signaling, timer.
 *
 * The Yjs CRDT half lives in yjsSocket.ts. It finds the active room doc via
 * `socket.data.room`, which the join handlers here set on both the modern
 * (`room:join`) and legacy (`join-room`, emitted by the editor component)
 * entry points.
 *
 * WebRTC (P2P video/audio): the server NEVER touches media — it only
 * relays signaling (offer/answer/ICE) between the two sockets in a room.
 */

/** The shape of socket.data this handler maintains (user set by initSocket). */
interface SocketDataShape {
  user?: { id: string; role?: string; email?: string };
  room?: string;
  name?: string;
  [key: string]: unknown;
}

/** Minimal cached permission check result for a room. */
interface RoomGuard {
  allowed: boolean;
}

export function initRoomSocket(io: Server) {
  io.on('connection', (socket: Socket) => {
    // The handshake is already authenticated: socket.data.user is { id, role, email }
    const user = socket.data.user;
    if (!user) return;

    // Local state for the socket session
    let currentRoomId: string | null = null;

    // Per-session permission cache (roomId → allowed) so high-frequency events
    // (debounced code updates, ICE candidates, signaling) don't hit Supabase
    // on every message.
    const guardCache = new Map<string, RoomGuard>();

    /** Cached participation check for high-frequency events. */
    const canAccess = async (roomId: string): Promise<RoomGuard> => {
      const cached = guardCache.get(roomId);
      if (cached) return cached;

      const { data: room, error: roomError } = await supabase
        .from('rooms')
        .select('*')
        .eq('id', roomId)
        .single();

      if (roomError || !room) return { allowed: false };

      const result = assertParticipant(room, user.id, user.email);
      const guard: RoomGuard = { allowed: result.allowed };

      // Auto-add (email matched allowedEmails) — persist once per session.
      if (result.autoAdded) {
        const parts = Array.isArray(room.participants) ? room.participants : [];
        await supabase
          .from('rooms')
          .update({ participants: parts.includes(user.id) ? parts : [...parts, user.id] })
          .eq('id', roomId);
      }

      guardCache.set(roomId, guard);
      return guard;
    };

    // Enrich this session with the user's display name (used by the roster
    // so presence broadcasts show names, not just ids). Fire-and-forget:
    // a failed lookup just leaves name empty, never blocks the connection.
    void (async () => {
      try {
        const { data: profile } = await supabase
          .from('users')
          .select('name')
          .eq('id', user.id)
          .maybeSingle();
        const name =
          profile?.name ||
          (user.email && user.email.split('@')[0] ? user.email.split('@')[0] : 'Guest');
        (socket.data as SocketDataShape).name = name;
      } catch {
        /* non-fatal — roster falls back to empty name */
      }
    })();

    // Roster: list connected users' ids + roles + names + SOCKET ids for a
    // room. The socket id is what the client uses for the deterministic
    // WebRTC offerer rule (mySocketId < peerSocketId).
    const rosterFor = (roomId: string) => {
      const socketsInRoom = io.sockets.adapter.rooms.get(roomId) ?? new Set<string>();
      return Array.from(socketsInRoom)
        .map((socketId) => {
          const sock = io.sockets.sockets.get(socketId);
          const u = sock?.data?.user as { id?: string; role?: string } | undefined;
          if (!u?.id) return null;
          return {
            id: u.id,
            role: u.role ?? '',
            name: String((sock?.data as SocketDataShape | undefined)?.name ?? ''),
            socketId,
          };
        })
        .filter(
          (x): x is { id: string; role: string; name: string; socketId: string } => x !== null,
        );
    };

    const joinRoomInternal = (roomId: string) => {
      if (currentRoomId && currentRoomId !== roomId) socket.leave(currentRoomId);
      socket.join(roomId);
      currentRoomId = roomId;
      // The Yjs relay (yjsSocket.ts) finds the room's doc via socket.data.room.
      (socket.data as SocketDataShape).room = roomId;
    };

    /** Leave the current room; returns the room id we left (or null). */
    const leaveRoomInternal = (): string | null => {
      if (!currentRoomId) return null;
      const leaving = currentRoomId;
      socket.leave(leaving);
      currentRoomId = null;
      delete (socket.data as SocketDataShape).room;
      return leaving;
    };

    /** Tell everyone else in the room that this user left (presence + WebRTC). */
    const broadcastLeave = (roomId: string) => {
      io.to(roomId).emit('room:presence', { roomId, users: rosterFor(roomId) });
      socket.to(roomId).emit('webrtc:leave', { roomId, userId: user.id });
    };

    /** Shared join logic: check participation, auto-add, join + broadcast. */
    const performRoomJoin = async (
      roomId: string,
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!/^[\w-]{1,64}$/.test(String(roomId ?? ''))) {
        return { ok: false, error: 'Invalid room id' };
      }

      const { data: room, error: roomError } = await supabase
        .from('rooms')
        .select('*')
        .eq('id', roomId)
        .single();

      if (roomError || !room) return { ok: false, error: 'Room not found' };

      const authResult = assertParticipant(room, user.id, user.email);
      if (!authResult.allowed) return { ok: false, error: 'Not a participant' };

      // If auto-added (email matched allowedEmails), persist the participant update.
      if (authResult.autoAdded) {
        const parts = Array.isArray(room.participants) ? room.participants : [];
        await supabase
          .from('rooms')
          .update({ participants: parts.includes(user.id) ? parts : [...parts, user.id] })
          .eq('id', roomId);
      }

      joinRoomInternal(roomId);

      // Broadcast updated presence to everyone in the room so both browsers
      // flip from "0 online" to the real count.
      io.to(roomId).emit('room:presence', { roomId, users: rosterFor(roomId) });

      return { ok: true };
    };

    // Join a room (the modern entry point — the client's Join button emits this).
    socket.on('room:join', async (roomId: string, ack?: (r: { ok: boolean; error?: string }) => void) => {
      try {
        const result = await performRoomJoin(roomId);
        ack?.(result);
      } catch (err) {
        console.error('[room:join] error:', err);
        ack?.({ ok: false, error: err instanceof Error ? err.message : 'Internal error' });
      }
    });

    // Leave a room.
    socket.on('room:leave', () => {
      const leaving = leaveRoomInternal();
      if (leaving) broadcastLeave(leaving);
    });

    // Legacy join-room — emitted by the Yjs editor component. It carries the
    // ack the editor waits on before opening the editor channel, so it must
    // behave exactly like room:join (participation check + data.room + ack).
    socket.on('join-room', async (roomId: string, ack?: (r: { ok: boolean; error?: string }) => void) => {
      try {
        const result = await performRoomJoin(roomId);
        ack?.(result);
      } catch (err) {
        console.error('[join-room] error:', err);
        ack?.({ ok: false, error: err instanceof Error ? err.message : 'Internal error' });
      }
    });

    // Legacy leave aliases (the editor emits yjs-leave-room on unmount).
    socket.on('leave-room', () => {
      const leaving = leaveRoomInternal();
      if (leaving) broadcastLeave(leaving);
    });
    socket.on('yjs-leave-room', () => {
      const leaving = leaveRoomInternal();
      if (leaving) broadcastLeave(leaving);
    });

    // --- Cleanup: drop presence when this socket leaves the app entirely.
    socket.on('disconnect', () => {
      const leaving = leaveRoomInternal();
      if (leaving) broadcastLeave(leaving);
    });

    // Chat history on (re)connect
    socket.on('get:chat:history', async (roomId: string) => {
      try {
        const { data: history, error } = await supabase
          .from('messages')
          .select('*')
          .eq('room_id', roomId)
          .order('created_at', { ascending: false })
          .limit(100);

        if (error) throw error;
        socket.emit('chat:history', (history ?? []).reverse());
      } catch (err) {
        console.error('[socket] history error:', err);
      }
    });

    // Chat message (persist + broadcast)
    socket.on(
      'chat:message',
      async (payload: { roomId: string; text: string }, ack?: (r: { ok: boolean; error?: string }) => void) => {
        try {
          const { roomId, text } = payload ?? ({} as { roomId: string; text: string });
          const trimmed = typeof text === 'string' ? text.trim().slice(0, 5000) : '';
          if (!trimmed) return ack?.({ ok: false, error: 'Empty message' });

          const { data: room, error: roomError } = await supabase
            .from('rooms')
            .select('*')
            .eq('id', roomId)
            .single();

          if (roomError || !room) return ack?.({ ok: false, error: 'Room not found' });

          const authResult = assertParticipant(room, user.id, user.email);
          if (!authResult.allowed) return ack?.({ ok: false, error: 'Not a participant' });

          if (authResult.autoAdded) {
            const parts = Array.isArray(room.participants) ? room.participants : [];
            await supabase
              .from('rooms')
              .update({ participants: parts.includes(user.id) ? parts : [...parts, user.id] })
              .eq('id', roomId);
          }

          const { data: sender, error: senderError } = await supabase
            .from('users')
            .select('name, role')
            .eq('id', user.id)
            .single();

          if (senderError) throw senderError;

          const { data: messageDoc, error: msgError } = await supabase
            .from('messages')
            .insert({
              room_id: roomId,
              sender_id: user.id,
              sender_name: sender?.name || 'Unknown',
              sender_role: sender?.role || 'candidate',
              text: trimmed,
            })
            .select()
            .single();

          if (msgError) throw msgError;

          // Broadcast to entire room including sender. All fields are
          // normalized so the client never receives undefined/null strings.
          io.to(roomId).emit('chat:message', {
            id: String(messageDoc?.id ?? ''),
            roomId: String(messageDoc?.room_id ?? roomId),
            senderId: String(messageDoc?.sender_id ?? user.id),
            senderName: messageDoc?.sender_name || sender?.name || 'Unknown',
            senderRole: messageDoc?.sender_role || sender?.role || 'candidate',
            text: messageDoc?.text ?? trimmed,
            createdAt: messageDoc?.created_at ?? new Date().toISOString(),
          });
          ack?.({ ok: true });
        } catch (err) {
          console.error('[socket] chat:message error:', err);
          ack?.({ ok: false, error: err instanceof Error ? err.message : 'Internal error' });
        }
      },
    );

    // Code: update — the lightweight fallback channel. The debounced full-text
    // payload is persisted to the room row (survives Yjs doc reloads) and
    // fanned out to the other socket so code always syncs even if the Yjs
    // relay is a beat behind. No per-message Supabase checks: participation
    // is validated once and cached per session.
    socket.on(
      'code:update',
      async (
        payload: { roomId: string; code?: string; language?: string },
        ack?: (r: { ok: boolean; error?: string }) => void,
      ) => {
        try {
          const { roomId } = payload ?? ({} as { roomId: string });
          if (!/^[\w-]{1,64}$/.test(String(roomId ?? ''))) return;

          const guard = await canAccess(roomId);
          if (!guard.allowed) {
            ack?.({ ok: false, error: 'Permission denied' });
            return;
          }

          const patch: { code?: string; language?: string } = {};
          if (typeof payload?.code === 'string') patch.code = payload.code.slice(0, 200_000);
          if (typeof payload?.language === 'string' && payload.language) patch.language = payload.language;

          if (patch.code !== undefined || patch.language !== undefined) {
            await supabase.from('rooms').update(patch).eq('id', roomId);
          }

          // Relay to the other socket(s) in the room (the sender sees its own
          // local state already; only the peer needs the update).
          socket.to(roomId).emit('code:update', {
            roomId,
            code: patch.code ?? '',
            language: patch.language,
            userId: user.id,
          });
          ack?.({ ok: true });
        } catch (err) {
          console.error('[socket] code:update error:', err);
          ack?.({ ok: false, error: err instanceof Error ? err.message : 'Internal error' });
        }
      },
    );

    // Code: language
    socket.on(
      'code:language',
      async (payload: { roomId: string; language: string }, ack?: (r: { ok: boolean; error?: string }) => void) => {
        try {
          const { roomId, language } = payload ?? ({} as { roomId: string; language: string });

          const guard = await canAccess(roomId);
          if (!guard.allowed) {
            ack?.({ ok: false, error: 'Permission denied' });
            return;
          }

          await supabase.from('rooms').update({ language }).eq('id', roomId);
          socket.to(roomId).emit('code:language', { roomId, language });
          ack?.({ ok: true });
        } catch (err) {
          console.error('[socket] code:language error:', err);
          ack?.({ ok: false, error: err instanceof Error ? err.message : 'Internal error' });
        }
      },
    );

    // --- WebRTC signaling relay (P2P media; server only forwards).
    //
    // The browser creates an RTCPeerConnection, adds its local tracks, and
    // offers/answers over these events. The server verifies participation
    // (cached) and relays the signal to the OTHER socket(s) in the room —
    // never to the sender, never inspecting SDP/candidates.
    const relaySignal = (
      event: 'webrtc:offer' | 'webrtc:answer' | 'webrtc:ice-candidate' | 'webrtc:ready',
    ) => {
      socket.on(event, async (payload: Record<string, unknown>) => {
        try {
          const roomId = typeof payload?.roomId === 'string' ? payload.roomId : '';
          if (!/^[\w-]{1,64}$/.test(roomId)) return;

          const guard = await canAccess(roomId);
          if (!guard.allowed) return;

          const { sdp, candidate, ...rest } = payload;
          socket.to(roomId).emit(event, {
            ...rest,
            from: user.id,
            fromName: String((socket.data as SocketDataShape).name ?? ''),
            ...(sdp !== undefined ? { sdp } : {}),
            ...(candidate !== undefined ? { candidate } : {}),
          });
        } catch (err) {
          console.error(`[socket] ${event} error:`, err);
        }
      });
    };

    relaySignal('webrtc:offer');
    relaySignal('webrtc:answer');
    relaySignal('webrtc:ice-candidate');
    relaySignal('webrtc:ready');

    // Explicit "I'm leaving WebRTC" — tell peers to close their connections.
    socket.on('webrtc:leave', async (payload: { roomId?: string }) => {
      try {
        const roomId = typeof payload?.roomId === 'string' ? payload.roomId : currentRoomId ?? '';
        if (!roomId) return;
        const guard = await canAccess(roomId);
        if (!guard.allowed) return;
        socket.to(roomId).emit('webrtc:leave', { roomId, userId: user.id });
      } catch (err) {
        console.error('[socket] webrtc:leave error:', err);
      }
    });

    // Timer: update — interviewer-only controls, broadcast to the whole room.
    // Clients send either a flat payload ({ roomId, isRunning, ... }) or the
    // nested TimerState ({ roomId, timer: { isRunning, startedAt, pausedMs } });
    // both shapes are accepted.
    socket.on(
      'timer:update',
      async (
        payload: {
          roomId: string;
          isRunning?: boolean;
          startedAt?: string | null;
          pausedMs?: number;
          timer?: { isRunning: boolean; startedAt: string | null; pausedMs: number };
        },
        ack?: (r: { ok: boolean; error?: string }) => void,
      ) => {
        try {
          const { roomId } = payload ?? ({} as { roomId: string });
          // Clients (the Timer component) send the TimerState nested: { roomId, timer }
          const isRunning = Boolean(payload?.isRunning ?? payload?.timer?.isRunning);
          const startedAt: string | null | undefined =
            payload?.startedAt !== undefined ? payload?.startedAt : payload?.timer?.startedAt;
          const pausedMsIn: number | undefined =
            payload?.pausedMs !== undefined ? payload?.pausedMs : payload?.timer?.pausedMs;

          const { data: room, error: roomError } = await supabase
            .from('rooms')
            .select('*')
            .eq('id', roomId)
            .single();

          if (roomError || !room) return;

          // Timer is an interviewer-only control surface.
          const roomOwnerId = String(room.owner_id ?? '');
          if (user.id !== roomOwnerId) {
            ack?.({ ok: false, error: 'Only the interviewer can control the timer' });
            return;
          }

          let startedAtOut: string | null = room.timer_started_at ?? null;
          let pausedMsOut: number = Number(room.timer_paused_ms ?? 0);

          if (isRunning) {
            startedAtOut = startedAt ?? new Date().toISOString();
            pausedMsOut = pausedMsIn ?? 0;
          } else {
            const startMs = startedAtOut ? new Date(startedAtOut).getTime() : Date.now();
            const elapsedMs = Math.max(0, Date.now() - startMs);
            // Fold the elapsed time into the paused total (ms stays ms).
            pausedMsOut = pausedMsOut + Math.floor(elapsedMs);
            startedAtOut = null;
          }

          const { error: updateError } = await supabase
            .from('rooms')
            .update({
              timer_is_running: isRunning,
              timer_started_at: startedAtOut,
              timer_paused_ms: pausedMsOut,
            })
            .eq('id', roomId);

          if (updateError) throw updateError;

          // Sync timer state to the whole room.
          io.to(roomId).emit('timer:update', {
            roomId,
            timer: {
              isRunning,
              startedAt: startedAtOut,
              pausedMs: pausedMsOut,
            },
          });
          ack?.({ ok: true });
        } catch (err) {
          console.error('[socket] timer:update error:', err);
          ack?.({ ok: false, error: err instanceof Error ? err.message : 'Internal error' });
        }
      },
    );

    // Presence ping — any participant can request the current roster.
    socket.on('room:presence', async (roomId: string) => {
      try {
        const guard = await canAccess(roomId);
        if (!guard.allowed) return;
        io.to(roomId).emit('room:presence', { roomId, users: rosterFor(roomId) });
      } catch (err) {
        console.error('[socket] room:presence error:', err);
      }
    });
  });
}
