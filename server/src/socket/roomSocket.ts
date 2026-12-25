import type { Server, Socket } from 'socket.io';
import { Types } from 'mongoose';
import { Room, type RoomDocument } from '../models/room.model';
import { User, type UserRole } from '../models/user.model';
import { MessageModel } from '../models/message.model';
import { assertParticipant, quickParticipant } from '../services/room.service';

/**
 * Room-scoped Socket.IO events — chat, presence, code-language, timer relay.
 *
 * Each Mongo room maps to a Socket.IO "room" (name-scoped pub/sub).
 * The handshake is already authenticated (socket.ts): the WebSocket upgrade
 * carries the same httpOnly JWT cookie, so `socket.data.user` is the
 * verified principal { id, role, email }.
 */

export function initRoomSocket(io: Server) {
  // Roster: list user IDs connected to a room
  const rosterFor = (roomId: string) => {
    const participants = io.sockets.adapter.rooms.get(roomId) ?? new Set();
    return Array.from(participants)
      .map((socketId) => {
        const sock = io.sockets.sockets.get(socketId);
        return sock?.data?.user ? { id: sock.data.user.id, role: sock.data.user.role } : null;
      })
      .filter(Boolean);
  };

  // Chat history on (re)connect
  socket.on('get:chat:history', async (roomId: string, since?: Date) => {
    const oid = new Types.ObjectId(roomId);
    const history = await MessageModel.find({ roomId })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    socket.emit('chat:history', history);
  });

  // ----- Spec-name events (preferred) -----

  // Join a room
  socket.on('room:join', async (roomId: string, ack?: (r: unknown) => void) => {
    try {
      // join logic handled by enterRoom in client or server middleware
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err instanceof Error ? err.message : 'Internal error' });
    }
  });

  // Leave a room
  socket.on('room:leave', () => {
    exitRoom(roomId);
  });

  socket.on('leave-room', () => {
    exitRoom(roomId);
  });

  // Chat message (persist + broadcast)
  socket.on('chat:message', async (payload: { roomId: string; text: string }, ack?: (r: unknown) => void) => {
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
      const message = await MessageModel.create({
        roomId: oid,
        senderId: user.id,
        text: trimmed,
        senderName: sender?.name,
        senderRole: sender?.role,
      });
      // Broadcast to entire room including sender
      io.to(roomId).emit('chat:message', {
        id: message._id,
        roomId: message.roomId,
        senderId: message.senderId,
        senderName: message.senderName,
        senderRole: message.senderRole,
        text: message.text,
        createdAt: message.createdAt,
      });
      ack?.({ ok: true });
    } catch (err) {
      console.error('[socket] chat:message error:', err);
      ack?.({ ok: false, error: err instanceof Error ? err.message : 'Internal error' });
    }
  });

  // Code: update
  socket.on('code:update', async (payload: { roomId: string; code: string }, ack?: (r: unknown) => void) => {
    try {
      const { roomId, code } = payload;
      const oid = new Types.ObjectId(roomId);
      const room = await Room.findById(oid);
      if (!room) return;
      if (!quickParticipant(room, user.id, user.email)) return;
      room.code = code;
      await room.save();
      socket.to(roomId).emit('code:update', { roomId, code });
      ack?.({ ok: true });
    } catch (err) {
      console.error('[socket] code:update error:', err);
      ack?.({ ok: false, error: err instanceof Error ? err.message : 'Internal error' });
    }
  });

  // Code: language
  socket.on('code:language', async (payload: { roomId: string; language: string }, ack?: (r: unknown) => void) => {
    try {
      const { roomId, language } = payload;
      const oid = new Types.ObjectId(roomId);
      const room = await Room.findById(oid);
      if (!room) return;
      if (!quickParticipant(room, user.id, user.email)) return;
      room.language = language;
      await room.save();
      socket.to(roomId).emit('code:language', { roomId, language });
      ack?.({ ok: true });
    } catch (err) {
      console.error('[socket] code:language error:', err);
      ack?.({ ok: false, error: err instanceof Error ? err.message : 'Internal error' });
    }
  });

  // Timer: update
  socket.on('timer:update', async (payload: { roomId: string; isRunning: boolean; startedAt?: string; pausedMs?: number }, ack?: (r: unknown) => void) => {
    try {
      const { roomId, isRunning, startedAt, pausedMs } = payload;
      const oid = new Types.ObjectId(roomId);
      const room = await Room.findById(oid);
      if (!room) return;
      if (!quickParticipant(room, user.id, user.email)) return;
      if (isRunning) {
        room.timer = { isRunning: true, startedAt: startedAt ?? undefined, pausedMs: pausedMs ?? 0 };
      } else {
        const elapsed = room.timer.startedAt ? Date.now() - new Date(room.timer.startedAt).getTime() : 0;
        room.timer = {
          isRunning: false,
          startedAt: undefined,
          pausedMs: (pausedMs ?? 0) + Math.floor(elapsed / 1000),
        };
      }
      await room.save();
      // Sync timer state to the whole room
      io.to(roomId).emit('timer:update', {
        roomId,
        isRunning,
        startedAt: room.timer.startedAt,
        pausedMs: room.timer.pausedMs,
      });
      ack?.({ ok: true });
    } catch (err) {
      console.error('[socket] timer:update error:', err);
      ack?.({ ok: false, error: err instanceof Error ? err.message : 'Internal error' });
    }
  });

  // Room: start-requested (candidate requests start)
  socket.on('room:start-requested', async (roomId: string, ack?: (r: unknown) => void) => {
    try {
      // Call the service function - but it needs room/interviewer info
      // We'll emit the event and let the server-side handle it
      // For now, just acknowledge
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err instanceof Error ? err.message : 'Internal error' });
    }
  });

  // ----- Legacy aliases (Yjs provider still emits these) -----

  socket.on('join-room', async (roomId: string, ack?: (r: unknown) => void) => {
    try {
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err instanceof Error ? err.message : 'Internal error' });
    }
  });

  socket.on('leave-room', async (ack?: (r: unknown) => void) => {
    try {
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err instanceof Error ? err.message : 'Internal error' });
    }
  });

  socket.on('yjs-leave-room', async (ack?: (r: unknown) => void) => {
    try {
      ack?.({ ok: true });
    } catch (err) {
      ack?.({ ok: false, error: err instanceof Error ? err.message : 'Internal error' });
    }
  });

  // Presence
  socket.on('room:presence', () => {
    socket.to(roomId).emit('room:presence', { roomId, users: rosterFor(roomId) });
  });
}

/** Called by server middleware or client to join a room socketially. */
function enterRoom(roomId: string) {
  // Join the Socket.IO room
  socket.join(roomId);
}

function exitRoom(roomId: string) {
  socket.leave(roomId);
}