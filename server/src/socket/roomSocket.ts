import type { Server, Socket } from 'socket.io';
import { Types } from 'mongoose';
import { Room, type RoomDocument } from '../models/room.model';
import { User, type UserRole } from '../models/user.model';
import { Message } from '../models/message.model';
import { assertParticipant } from '../services/room.service';

/**
 * Room-scoped Socket.IO events — chat, presence, code-language, timer relay.
 *
 * How the pieces fit:
 *   - The handshake is already authenticated (socket.ts): the WebSocket
 *     upgrade carries the same httpOnly JWT cookie, so
 *     `socket.data.user` is the verified principal { id, role, email }.
 *   - Each Mongo room maps to a Socket.IO "room" (name-scoped pub/sub).
 *     socket.join(roomId) puts us in it; socket.to(roomId) fans out to
 *     everyone else.
 *   - Presence = in-memory Map of live sockets per room. On disconnect we
 *     re-broadcast the roster so peers converge on the same list.
 *
 * Events (spec names):
 *   client → server: room:join, room:leave, chat:message, code:language,
 *                    timer:update (relay)
 *   server → client: room:presence, chat:message, code:language, code:update,
 *                    timer:update, room:start-requested
 *
 * `join-room` remains an alias of `room:join`: the Yjs provider keys its
 * sync protocol off `socket.data.room`, which only `room:join` sets.
 */

type Principal = { id: string; role: UserRole; email?: string };

function getUser(socket: Socket): Principal {
  return socket.data.user as Principal;
}

/** Fast, safe participation check against a raw (unpopulated) room doc. */
function quickParticipant(room: RoomDocument, userId: string, userEmail?: string): boolean {
  const uid = new Types.ObjectId(userId);
  if (room.interviewerId?.equals(uid)) return true;
  for (const p of room.participants ?? []) {
    if (p.equals(uid)) return true;
  }
  if (room.candidateId?.equals(uid)) return true;
  if (userEmail) {
    const lower = userEmail.toLowerCase();
    if ((room.allowedEmails ?? []).some((e) => e.toLowerCase() === lower)) return true;
  }
  return false;
}

export function initRoomSocket(io: Server) {
  // roomId → live socket IDs (ephemeral presence by definition).
  const onlineInRoom = new Map<string, Set<string>>();

  /** The roster of users currently in a room (best-effort cached names). */
  function rosterFor(roomId: string, extra?: { userId: string; name: string; role: UserRole }) {
    const online = onlineInRoom.get(roomId) ?? new Set();
    const users = Array.from(online)
      .map((sid) => io.sockets.sockets.get(sid))
      .filter((s): s is Socket => Boolean(s))
      .map((s) => {
        const u = getUser(s);
        return {
          userId: u.id,
          name: ((s.data as Record<string, unknown>).userName as string | undefined) ?? '',
          role: u.role,
        };
      });
    if (extra && users.every((u) => u.userId !== extra.userId)) {
      users.push({ userId: extra.userId, name: extra.name, role: extra.role });
    }
    return users;
  }

  io.on('connection', (socket) => {
    const user = getUser(socket);

    /** Register this socket in a room and broadcast the new presence roster. */
    async function enterRoom(roomId: string) {
      let oid: Types.ObjectId;
      try {
        oid = new Types.ObjectId(roomId);
      } catch {
        throw new Error('Invalid room ID');
      }
      const room = await Room.findById(oid);
      if (!room) throw new Error('Room not found');
      if (!quickParticipant(room, user.id, user.email)) throw new Error('Not a participant');

      // Best-effort name for presence chips (cached on socket.data).
      if (!(socket.data as Record<string, unknown>).userName) {
        const doc = await User.findById(user.id).select('name').lean();
        (socket.data as Record<string, unknown>).userName = doc?.name ?? user.email;
      }

      socket.join(roomId);
      (socket.data as Record<string, unknown>).room = roomId;

      const online = onlineInRoom.get(roomId) ?? new Set();
      online.add(socket.id);
      onlineInRoom.set(roomId, online);

      const selfName = String((socket.data as Record<string, unknown>).userName ?? '');

      // Full roster for the newcomer (their own entry included).
      socket.emit('room:presence', {
        roomId,
        users: rosterFor(roomId, { userId: user.id, name: selfName, role: user.role }),
      });
      // Roster for everyone else.
      socket.to(roomId).emit('room:presence', { roomId, users: rosterFor(roomId) });

      // Chat restore on (re)connect: live events only carry NEW messages.
      const history = await Message.find({ roomId: oid })
        .sort({ createdAt: 1 })
        .limit(100)
        .lean();
      socket.emit('chat:history', history);
    }

    const handleJoin = async (roomId: string, ack?: (r: unknown) => void) => {
      try {
        await enterRoom(roomId);
        ack?.({ ok: true });
      } catch (err) {
        ack?.({ ok: false, error: err instanceof Error ? err.message : 'Internal error' });
      }
    };

    // Spec name + legacy alias (the Yjs provider still emits `join-room`).
    socket.on('room:join', handleJoin);
    socket.on('join-room', handleJoin);

    const handleLeave = (roomId: string, ack?: (r: unknown) => void) => {
      exitRoom(roomId);
      ack?.({ ok: true });
    };
    socket.on('room:leave', handleLeave);
    socket.on('leave-room', handleLeave);
    socket.on('yjs-leave-room', handleLeave);

    /** Chat: persist + broadcast to the WHOLE room (sender included —
     *  the socket echo is the source of truth for ordering). */
    socket.on(
      'chat:message',
      async (payload: { roomId: string; text: string }, ack?: (r: unknown) => void) => {
        try {
          const { roomId, text } = payload;
          const trimmed = typeof text === 'string' ? text.trim().slice(0, 5000) : '';
          if (!trimmed) return ack?.({ ok: false, error: 'Empty message' });
          const oid = new Types.ObjectId(roomId);
          const room = await Room.findById(oid);
          if (!room) return ack?.({ ok: false, error: 'Room not found' });
          if (!quickParticipant(room, user.id, user.email)) {
            return ack?.({ ok: false, error: 'Not a participant' });
          }
          const sender = await User.findById(user.id).select('name role').lean();
          const message = await Message.create({
            roomId: oid,
            senderId: user.id,
            text: trimmed,
            senderName: sender?.name,
            senderRole: sender?.role,
          });
          socket.to(roomId).emit('chat:message', message);
          ack?.({ ok: true, message });
        } catch (err) {
          console.error('[chat:message] error:', err);
          ack?.({ ok: false, error: 'Internal error' });
        }
      }
    );

    /** Language switch: persist on the room, tell the other pane. */
    socket.on('code:language', async (payload: { roomId: string; language: string }) => {
      try {
        const { roomId, language } = payload;
        const room = await Room.findById(roomId);
        if (!room) return;
        assertParticipant(room, user.id, user.email);
        room.language = language;
        await room.save();
        socket.to(roomId).emit('code:language', { roomId, language });
        // Signal that the shared code context changed (clients may resync).
        socket.to(roomId).emit('code:update', { roomId, language, at: Date.now() });
      } catch (err) {
        console.error('[code:language] error:', err);
      }
    });

    /** Timer relay: the interviewer's REST call is authoritative; this
     *  event just keeps the other pane in step. */
    socket.on('timer:update', (payload: { roomId: string; timer?: unknown }) => {
      socket.to(payload.roomId).emit('timer:update', payload);
    });

    /** Clean presence on drop; peers converge via the roster broadcast. */
    socket.on('disconnect', (reason) => {
      const roomId = (socket.data as Record<string, unknown>).room as string | undefined;
      if (roomId) exitRoom(roomId);
      console.log(`🔌 Socket disconnected (${reason}): ${socket.id}`);
    });

    function exitRoom(roomId: string) {
      socket.leave(roomId);
      const online = onlineInRoom.get(roomId);
      if (online) {
        online.delete(socket.id);
        if (online.size === 0) onlineInRoom.delete(roomId);
      }
      socket.to(roomId).emit('room:presence', { roomId, users: rosterFor(roomId) });
    }
  });
}
