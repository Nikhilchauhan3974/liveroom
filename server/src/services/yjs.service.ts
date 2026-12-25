import * as Y from 'yjs';
import { supabase } from '../db';

/**
 * Yjs ↔ Supabase persistence.
 *
 * loadYDocument   — loads stored code from Supabase rooms table into Y.Doc.
 * persistYDocument — saves editor code back to Supabase rooms table (debounced).
 */

const PERSIST_DEBOUNCE_MS = 2_000;
const timers = new Map<string, NodeJS.Timeout>();

export async function loadYDocument(roomId: string, doc: Y.Doc): Promise<void> {
  try {
    const { data: room, error } = await supabase
      .from('rooms')
      .select('code')
      .eq('id', roomId)
      .single();

    if (!error && room && room.code) {
      const ytext = doc.getText('monaco');
      if (ytext.length === 0) {
        ytext.insert(0, room.code);
      }
    }
  } catch (err) {
    console.error(`[yjs] loadYDocument error for ${roomId}:`, err);
  }
}

export function persistYDocument(
  roomId: string,
  doc: Y.Doc,
  opts: { final?: boolean } = {}
): Promise<void> {
  if (opts.final) {
    const pending = timers.get(roomId);
    if (pending) clearTimeout(pending);
    timers.delete(roomId);
    return doPersist(roomId, doc);
  }

  const existing = timers.get(roomId);
  if (existing) clearTimeout(existing);
  timers.set(
    roomId,
    setTimeout(() => {
      timers.delete(roomId);
      doPersist(roomId, doc).catch((err) =>
        console.error(`[yjs] persist failed for ${roomId}:`, err)
      );
    }, PERSIST_DEBOUNCE_MS)
  );
  return Promise.resolve();
}

async function doPersist(roomId: string, doc: Y.Doc): Promise<void> {
  try {
    const code = doc.getText('monaco').toString();
    await supabase
      .from('rooms')
      .update({ code })
      .eq('id', roomId);
  } catch (err) {
    console.error(`[yjs] doPersist error for ${roomId}:`, err);
  }
}
