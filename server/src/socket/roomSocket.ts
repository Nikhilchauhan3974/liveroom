import type { Server, Socket } from 'socket.io';
import { supabase } from '../db';
import {
  assertParticipant,
  mapRoomSupabaseToTs,
  generateInviteCodeAsync,
  findByInviteCode,
  listMyRooms,
  findByIdForAuth,
  createRoom,
  joinByInviteCode,
  joinRoom,
  updateStatus,
  setNotes,
  getNotes,
  getMessages,
  addMessage,
  getRating,
  setRating,
  setLanguage,
  requestStart,
  getTimer,
  startTimer,
  stopTimer,
  resetTimer
} from '../services/room.service';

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
        // Use MessageModel which is now Supabase-based
        const { data: history, error } = await supabase
          .from('messages')
          .select('*')
          .eq('room_id', roomId)
          .order('created_at', { ascending: false })
          .limit(100);

        if (error) throw error;
        socket.emit('chat:history', history?.reverse() || []);
      } catch (err) {
        console.error('[socket] history error:', err);
      }
    });

    // Join a room
    socket.on('room:join', async (roomId: string, ack?: (r: any) => void) => {
      try {
        // Check participation + auto-add if email matches allowedEmails
        const { data: room, error: roomError } = await supabase
          .from('rooms')
          .select('*')
          .eq('id', roomId)
          .single();

        if (roomError || !room) return ack?.({ ok: false, error: 'Room not found' });

        const authResult = assertParticipant(room, user.id, user.email);
        if (!authResult.allowed) return ack?.({ ok: false, error: 'Not a participant' });

        // If auto-added, persist the participant update
        if (authResult.autoAdded) {
          await supabase.from('rooms').update({ participants: [...room.participants, user.id] }).eq('id', roomId);
        }

        joinRoomInternal(roomId);

        // Broadcast updated presence to everyone in the room
        io.to(roomId).emit('room:presence', { roomId, users: rosterFor(roomId) });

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

        // Check room exists and user is participant via Supabase
        const { data: room, error: roomError } = await supabase
          .from('rooms')
          .select('*')
          .eq('id', roomId)
          .single();

        if (roomError || !room) return ack?.({ ok: false, error: 'Room not found' });

        // Check participation using assertParticipant
        const authResult = assertParticipant(room, user.id, user.email);
        if (!authResult.allowed) return ack?.({ ok: false, error: 'Not a participant' });

        // If auto-added, persist the participant update
        if (authResult.autoAdded) {
          await supabase.from('rooms').update({ participants: [...room.participants, user.id] }).eq('id', roomId);
        }

        const { data: sender, error: senderError } = await supabase
          .from('users')
          .select('name, role')
          .eq('id', user.id)
          .single();

        if (senderError) throw senderError;

        // Create the message
        const { data: messageDoc, error: msgError } = await supabase
          .from('messages')
          .insert({
            room_id: roomId,
            sender_id: user.id,
            sender_name: sender.name || 'Unknown',
            sender_role: sender.role || 'candidate',
            text: trimmed,
          })
          .select()
          .single();

        if (msgError) throw msgError;

        // Broadcast to entire room including sender
        io.to(roomId).emit('chat:message', {
          id: messageDoc.id,
          roomId: messageDoc.room_id,
          senderId: messageDoc.sender_id,
          senderName: messageDoc.sender_name,
          senderRole: messageDoc.sender_role,
          text: messageDoc.text,
          createdAt: messageDoc.created_at,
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

        // Check room exists and user is participant via Supabase
        const { data: room, error: roomError } = await supabase
          .from('rooms')
          .select('*')
          .eq('id', roomId)
          .single();

        if (roomError || !room) return;

        // Check participation using assertParticipant
        const authResult = assertParticipant(room, user.id, user.email);
        if (!authResult.allowed) {
          ack?.({ ok: false, error: 'Permission denied' });
          return;
        }

        // If auto-added, persist the participant update
        if (authResult.autoAdded) {
          await supabase.from('rooms').update({ participants: [...room.participants, user.id] }).eq('id', roomId);
        }

        const { error: updateError } = await supabase
          .from('rooms')
          .update({ code })
          .eq('id', roomId);

        if (updateError) throw updateError;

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

        // Check room exists and user is participant via Supabase
        const { data: room, error: roomError } = await supabase
          .from('rooms')
          .select('*')
          .eq('id', roomId)
          .single();

        if (roomError || !room) return;

        // Check participation using assertParticipant
        const authResult = assertParticipant(room, user.id, user.email);
        if (!authResult.allowed) {
          ack?.({ ok: false, error: 'Permission denied' });
          return;
        }

        // If auto-added, persist the participant update
        if (authResult.autoAdded) {
          await supabase.from('rooms').update({ participants: [...room.participants, user.id] }).eq('id', roomId);
        }

        const { error: updateError } = await supabase
          .from('rooms')
          .update({ language })
          .eq('id', roomId);

        if (updateError) throw updateError;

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

        // Check room exists and user is participant via Supabase
        const { data: room, error: roomError } = await supabase
          .from('rooms')
          .select('*')
          .eq('id', roomId)
          .single();

        if (roomError || !room) return;

        // Check participation and interviewer role using assertParticipant
        const authResult = assertParticipant(room, user.id, user.email);
        if (!authResult.allowed) {
          ack?.({ ok: false, error: 'Permission denied' });
          return;
        }

        // If auto-added, persist the participant update
        if (authResult.autoAdded) {
          await supabase.from('rooms').update({ participants: [...room.participants, user.id] }).eq('id', roomId);
        }

        let startedAtOut = room.timer.startedAt;
        let pausedMsOut = room.timer.pausedMs;

        if (isRunning) {
          startedAtOut = startedAt ? startedAt : new Date().toISOString();
          pausedMsOut = pausedMs ?? 0;
        } else {
          const start = room.timer.startedAt ? new Date(room.timer.startedAt).getTime() : Date.now();
          const elapsed = Date.now() - start;
          pausedMsOut = (pausedMs ?? 0) + Math.floor(elapsed / 1000);
        }

        const { error: updateError } = await supabase
          .from('rooms')
          .update({ 
            timer_is_running: isRunning,
            timer_started_at: startedAtOut,
            timer_paused_ms: pausedMsOut
          })
          .eq('id', roomId);

        if (updateError) throw updateError;

        // Sync timer state to the whole room
        io.to(roomId).emit('timer:update', {
          roomId,
          isRunning,
          startedAt: startedAtOut,
          pausedMs: pausedMsOut,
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