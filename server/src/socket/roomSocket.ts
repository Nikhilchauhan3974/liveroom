import type { Server, Socket } from 'socket.io';
import { Types } from 'mongoose';
import { Room, type RoomDocument } from '../models/room.model';
import { Message } from '../models/message.model';
import type { UserRole } from '../models/user.model';

/**
 * Room-scoped Socket.IO events (chat + presence + typing).
 *
 * How the pieces fit:
 *   - The handshake is already authenticated by initSocket (socket.ts):
 *     the WebSocket upgrade carries the same httpOnly JWT cookie, so
 *     `socket.data.user` is the verified principal.
 *   - Each model-Room maps to a Socket.IO "room" (a name-scoped pub/sub
 *     channel). socket.join(roomId) puts us in it; socket.to(roomId).emit
 *     fans out to every OTHER participant.
 *   - Presence = in-memory Set of socket IDs per room. When a socket
 *     disconnects (tab close, network drop) we emit 'user-left'; on
 *     reconnect the client re-emits 'join-room' and we restore state.
 *
 * Events:
 *   client → server: join-room, leave-room, chat-message, typing-start, typing-stop
 *   server → client: user-joined, user-left, chat-message, typing, room-state
 */

type Principal = { id: string; role: UserRole };

function getUser(socket: Socket): Principal {
  return socket.data.user as Principal;
}

/**
 * Does userId hold a seat in this room?
 * Handles both raw and populated `candidateId`: a populated user document
 * carries `_id`; a raw ObjectId is compared directly.
 */
function isParticipant(room: RoomDocument, userId: Types.ObjectId): boolean {
  if (room.interviewerId.equals(userId)) return true;
  const cand = room.candidateId as unknown;
  if (!cand) return false;
  const candObj: { _id?: Types.ObjectId } = cand as { _id?: Types.ObjectId };
  const candId = candObj._id ?? (cand as Types.ObjectId);
  return candId.equals(userId);
}

export function initRoomSocket(io: Server) {
  // roomId → set of live socket IDs (presence). Intentionally in-memory:
  // "who is online right now" is ephemeral by definition.
  const onlineInRoom = new Map<string, Set<string>>();

  io.on('connection', (socket) => {
    const user = getUser(socket);

    /** Register this socket in a room and tell the rest who arrived. */
    async function enterRoom(roomId: string) {
      const oid = new Types.ObjectId(roomId);
      const room = await Room.findById(oid)
        .populate('interviewerId', 'name email')
        .populate('candidateId', 'name email');
      if (!room) throw new Error('Room not found');
      if (!isParticipant(room, new Types.ObjectId(user.id))) throw new Error('Not a participant');

      socket.join(roomId);
      (socket.data as Record<string, unknown>).room = roomId;
      socket.emit('room-state', {
        roomId,
        title: room.title,
        status: room.status,
        interviewer: room.interviewerId,
        candidate: room.candidateId,
      });
      // History so a reconnecting client can re-populate the chat pane
      // (live events only carry NEW messages — this is the restore path).
      const history = await Message.find({ roomId: oid })
        .sort({ createdAt: 1 })
        .limit(100)
        .populate('senderId', 'name email')
        .lean();
      socket.emit('chat-history', history);
    }

    socket.on('join-room', async (roomId: string, ack?: (r: unknown) => void) => {
      try {
        await enterRoom(roomId);
        const online = onlineInRoom.get(roomId) ?? new Set();
        online.add(socket.id);
        onlineInRoom.set(roomId, online);
        // Presence broadcast to everyone else in the room.
        socket.to(roomId).emit('user-joined', {
          userId: user.id,
          name: (socket.handshake.auth as Record<string, unknown>)?.name ?? 'Participant',
          role: user.role,
        });
        ack?.({ ok: true });
      } catch (err) {
        ack?.({ ok: false, error: err instanceof Error ? err.message : 'Internal error' });
      }
    });

    socket.on('leave-room', (roomId: string, ack?: (r: unknown) => void) => {
      exitRoom(socket, roomId);
      ack?.({ ok: true });
    });

    socket.on('chat-message', async (payload: { roomId: string; text: string }, ack?: (r: unknown) => void) => {
      try {
        const { roomId, text } = payload;
        const trimmed = typeof text === 'string' ? text.trim().slice(0, 5000) : '';
        if (!trimmed) return ack?.({ ok: false, error: 'Empty message' });
        const oid = new Types.ObjectId(roomId);
        const room = await Room.findById(oid);
        if (!room) return ack?.({ ok: false, error: 'Room not found' });
        if (!isParticipant(room, new Types.ObjectId(user.id))) {
          return ack?.({ ok: false, error: 'Not a participant' });
        }
        const message = await Message.create({ roomId: oid, senderId: user.id, text: trimmed });
        const populated = await message.populate('senderId', 'name email');
        // Broadcast to everyone in the room INCLUDING the sender — the
        // sender's own REST fallback (if any) already got 201; the socket
        // echo is the source of truth for ordering.
        socket.to(roomId).emit('chat-message', populated);
        ack?.({ ok: true, message: populated });
      } catch (err) {
        console.error('chat-message error:', err);
        ack?.({ ok: false, error: 'Internal error' });
      }
    });

    // Typing indicator: pure ephemeral relay. We deliberately do NOT
    // persist "X was typing" anywhere — it only matters while live.
    socket.on('typing-start', (roomId: string) => relayTyping(socket, roomId, true));
    socket.on('typing-stop', (roomId: string) => relayTyping(socket, roomId, false));

    // Timer control: interviewer can start/stop/reset the room timer.
    // We only broadcast a relay event — each client keeps its own
    // elapsed counter, synced by the shared socket roomId keyed here.
    socket.on('timer-start', (roomId: string) => {
      socket.to(roomId).emit('timer-update', {
        roomId,
        isRunning: true,
      });
    });
    socket.on('timer-stop', (roomId: string) => {
      socket.to(roomId).emit('timer-update', {
        roomId,
        isRunning: false,
      });
    });
    socket.on('timer-reset', (roomId: string) => {
      socket.to(roomId).emit('timer-update', {
        roomId,
        isRunning: false,
        elapsedMs: 0,
      });
    });

    // Network drop / tab close: clean presence, notify peers. This is
    // what makes "reconnection restores chat" visible — peers see you
    // leave and re-appear on reconnect.
    socket.on('disconnect', (reason) => {
      const roomId = (socket.data as Record<string, unknown>).room as string | undefined;
      if (roomId) exitRoom(socket, roomId);
      console.log(`🔌 Socket disconnected (${reason}): ${socket.id}`);
    });

    function exitRoom(socket: Socket, roomId: string) {
      socket.leave(roomId);
      const online = onlineInRoom.get(roomId);
      if (online) {
        online.delete(socket.id);
        if (online.size === 0) onlineInRoom.delete(roomId);
      }
      socket.to(roomId).emit('user-left', { userId: user.id });
    }
  });
}

function relayTyping(socket: Socket, roomId: string, isTyping: boolean) {
  const user = getUser(socket);
  socket.to(roomId).emit('typing', {
    userId: user.id,
    isTyping,
    at: Date.now(),
  });
}
