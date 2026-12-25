import type { Server } from 'socket.io';
import * as Y from 'yjs';
import { supabase } from '../db';
import { persistYDocument, loadYDocument } from '../services/yjs.service';

/**
 * Normalize a Socket.IO binary payload to a Uint8Array.
 * The same byte string can arrive as a Uint8Array, a Buffer or an
 * ArrayBuffer depending on the transport (websocket vs polling); Yjs only
 * accepts the typed form. Returns null when there is nothing to decode.
 */
function toUint8Array(v: unknown): Uint8Array | null {
  if (!v) return null;
  if (v instanceof Uint8Array) return v;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  return null;
}

/**
 * Yjs server relay — the CRDT half of the collaborative editor.
 *
 * The client uses ONE Socket.IO connection (the same socket that does
 * chat + presence in Phase 3). It first emits `join-room` (handled in
 * roomSocket.ts, which sets socket.data.room), then hands that same
 * socket to y-socket.io's SocketIOProvider. The provider speaks the
 * y-protocols sync protocol; this file is the thin server side:
 *
 *   sync-step-1     client state vector → reply with the updates it's missing
 *   sync-update     CRDT delta → apply to the shared Y.Doc, forward to peers
 *   awareness-update  cursor/selection → forward to peers (never persisted)
 *
 * Document storage: one in-memory Y.Doc per room while it's live. When
 * the last editor leaves we flush the full state to Supabase (rooms table)
 * and drop it; the next editor loads it back on join.
 */
export function initYjsSocket(io: Server) {
  // roomId → shared Y.Doc (single source of truth while the room is live)
  const docs = new Map<string, Y.Doc>();

  /** Get-or-create the shared doc for a room, hydrated from Supabase on first use. */
  async function getDoc(roomId: string): Promise<Y.Doc> {
    let doc = docs.get(roomId);
    if (doc) return doc;
    doc = new Y.Doc();
    docs.set(roomId, doc);
    await loadYDocument(roomId, doc);
    return doc;
  }

  /** The room a socket is editing, as set by roomSocket's `join-room`. */
  function roomOf(socket: import('socket.io').Socket): string | undefined {
    return (socket.data as Record<string, unknown>).room as string | undefined;
  }

  io.on('connection', (socket) => {
    // --- sync-step-1: one-shot handshake.
    socket.on(
      'sync-step-1',
      async (rawVector: unknown, reply: (u: Uint8Array) => void) => {
        const roomId = roomOf(socket);
        if (!roomId) return;
        try {
          const { data: room, error } = await supabase
            .from('rooms')
            .select('id, owner_id, candidate_id, participants')
            .eq('id', roomId)
            .single();

          if (error || !room) return;

          const userId = socket.data?.user?.id;
          const isParticipant =
            room.owner_id === userId ||
            room.candidate_id === userId ||
            (Array.isArray(room.participants) && room.participants.includes(userId));

          if (!isParticipant) return;

          const doc = await getDoc(roomId);
          const vector = toUint8Array(rawVector);
          const missing = Y.encodeStateAsUpdate(doc, vector ?? undefined);
          reply(missing);
        } catch (err) {
          console.error('[yjs] sync-step-1 error:', err);
        }
      },
    );

    // --- sync-update: CRDT delta from a peer.
    socket.on(
      'sync-update',
      async (rawUpdate: unknown) => {
        const roomId = roomOf(socket);
        if (!roomId) return;
        try {
          const doc = await getDoc(roomId);
          const update = toUint8Array(rawUpdate);
          if (update && update.byteLength > 0) {
            Y.applyUpdate(doc, update, 'peer');
            socket.to(roomId).emit('sync-update', update);
            persistYDocument(roomId, doc);
          }
        } catch (err) {
          console.error('[yjs] sync-update error:', err);
        }
      },
    );

    // --- awareness-update: who's here, where their cursor/selection is.
    socket.on('awareness-update', (payload: { update: Uint8Array; states: number[] }) => {
      const roomId = roomOf(socket);
      if (!roomId) return;
      socket.to(roomId).emit('awareness-update', payload);
    });

    // Cleanup: when the socket disconnects
    socket.on('disconnect', async (reason) => {
      const roomId = roomOf(socket);
      if (!roomId) return;

      const stillEditing = Array.from(io.sockets.sockets.values())
        .filter((s) => s.id !== socket.id && (s.data as Record<string, unknown>)?.room === roomId)
        .length > 0;

      if (!stillEditing) {
        const doc = docs.get(roomId);
        if (doc) {
          await persistYDocument(roomId, doc, { final: true });
          doc.destroy();
          docs.delete(roomId);
        }
      }
      console.log(`🔌 Yjs disconnect (${reason}): ${socket.id} (${roomId})`);
    });
  });
}
