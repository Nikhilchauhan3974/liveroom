import type { Server, Socket } from 'socket.io';
import { Types } from 'mongoose';
import { Room } from '../models/room.model';
import { User } from '../models/user.model';
import { MessageModel } from '../models/message.model';
import { assertParticipant } from '../services/room.service';

/**
 * Room-scoped Socket.IO events — chat, presence, code-language, timer relay.
 */
export function initRoomSocket(io: Server) {
  io.on('connection', (socket: Socket) => {
    // The handshake is already authenticated: socket.data.user is { id, role, email }
    const user = socket.data.user;
    if (!user) return;

    // Local state for the socket session
    let currentRoomId: string | null = null;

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

    const joinRoomInternal = (roomId: string) => {
      if (currentRoomId) socket.leave(currentRoomId);
      socket.join(roomId);
      currentRoomId = roomId;
    };

    const leaveRoomInternal = () => {
      if (currentRoomId) {
        socket.leave(currentRoomId);
        currentRoomId = null;
      }
    };

    // Chat history on (re)connect
    socket.on('get:chat:history', async (roomId: string) => {
      try {
        const history = await MessageModel.find({ roomId })
          .sort({ createdAt: -1 })
          .limit(100)
          .lean();
        socket.emit('chat:history', history.reverse());
      } catch (err) {
        console.error('[socket] history error:', err);
      }
    });

    // Join a room
    socket.on('room:join', async (roomId: string, ack?: (r: any) => void) => {
      try {
        joinRoomInternal(roomId);
        ack?.({ ok: true });
      } catch (err) {
        ack?.({ ok: false, error: err instanceof Error ? err.message : 'Internal error' });
      }
    });

    // Leave a room
    socket.on('room:leave', () => leaveRoomInternal());

    // Chat message (persist + broadcast)
    socket.on('chat:message', async (payload: { roomId: string; text: string }, ack?: (r: any) => void) => {
      try {
        const { roomId, text } = payload;
        const trimmed = typeof text === 'string' ? text.trim().slice(0, 5000) : '';
        if (!trimmed) return ack?.({ ok: false, error: 'Empty message' });

        const room = await Room.findById(roomId);
        if (!room) return ack?.({ ok: false, error: 'Room not found' });
        
        // Use service to check permission
        assertParticipant(room, user.id, user.email);

        const sender = await User.findById(user.id).select('name role').lean();
        // Safely create the message - ensure ObjectId is properly typed
        const messageDoc = await MessageModel.create({
          roomId: new Types.ObjectId(roomId),
          senderId: user.id,
          text: trimmed,
          senderName: sender?.name || 'Unknown',
          senderRole: (sender?.role as any) || 'candidate',
        } as any);

        // Broadcast to entire room including sender
        io.to(roomId).emit('chat:message', {
          id: messageDoc._id,
          roomId: messageDoc.roomId,
          senderId: messageDoc.senderId,
          senderName: messageDoc.senderName,
          senderRole: messageDoc.senderRole,
          text: messageDoc.text,
          createdAt: messageDoc.createdAt,
        } as any);
        ack?.({ ok: true });
      } catch (err) {
        console.error('[socket] chat:message error:', err);
        ack?.({ ok: false, error: err instanceof Error ? err.message : 'Internal error' });
      }
    });

    // Code: update
    socket.on('code:update', async (payload: { roomId: string; code: string }, ack?: (r: any) => void) => {
      try {
        const { roomId, code } = payload;
        const room = await Room.findById(roomId);
        if (!room) return;

        assertParticipant(room, user.id, user.email);

        room.code = code;
        await room.save();
        socket.to(roomId).emit('code:update', { roomId, code });
        ack?.({ ok: true });
      } catch (err) {
        console.error('[socket] code:update error:', err);
        ack?.({ ok: false, error: 'Permission denied' });
      }
    });

    // Code: language
    socket.on('code:language', async (payload: { roomId: string; language: string }, ack?: (r: any) => void) => {
      try {
        const { roomId, language } = payload;
        const room = await Room.findById(roomId);
        if (!room) return;

        assertParticipant(room, user.id, user.email);

        room.language = language;
        await room.save();
        socket.to(roomId).emit('code:language', { roomId, language });
        ack?.({ ok: true });
      } catch (err) {
        console.error('[socket] code:language error:', err);
        ack?.({ ok: false, error: 'Permission denied' });
      }
    });

    // Timer: update
    socket.on('timer:update', async (payload: { roomId: string; isRunning: boolean; startedAt?: string; pausedMs?: number }, ack?: (r: any) => void) => {
      try {
        const { roomId, isRunning, startedAt, pausedMs } = payload;
        const room = await Room.findById(roomId);
        if (!room) return;

        assertParticipant(room, user.id, user.email);

        if (isRunning) {
          room.timer = { isRunning: true, startedAt: startedAt ? new Date(startedAt) : new Date(), pausedMs: pausedMs ?? 0 };
        } else {
          const start = room.timer.startedAt ? new Date(room.timer.startedAt).getTime() : Date.now();
          const elapsed = Date.now() - start;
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
        ack?.({ ok: false, error: 'Permission denied' });
      }
    });

    // Legacy aliases
    socket.on('join-room', (roomId: string) => joinRoomInternal(roomId));
    socket.on('leave-room', () => leaveRoomInternal());
    socket.on('yjs-leave-room', () => leaveRoomInternal());

    // Presence
    socket.on('room:presence', (roomId: string) => {
      io.to(roomId).emit('room:presence', { roomId, users: rosterFor(roomId) });
    });
  });
}