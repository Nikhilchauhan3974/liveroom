import * as Y from 'yjs';
import { YDocument } from '../models/yDocument.model';

/**
 * Yjs ↔ MongoDB persistence.
 *
 * Two jobs:
 *   loadYDocument   — hydrate an in-memory Y.Doc from Mongo when the room
 *                     is (re)opened. Called once per room per server process.
 *   persistYDocument — write the full CRDT state back to Mongo, debounced
 *                     2s, plus a final write when the last editor leaves.
 *
 * Storing the full state (not per-update deltas) is deliberate: Yjs state
 * vectors are cheap, encodeStateAsUpdate(doc) is a few KB for interview-
 * sized code, and "load whole doc on join" is far simpler than a log of
 * updates you'd have to replay in order.
 */

const PERSIST_DEBOUNCE_MS = 2_000;
const timers = new Map<string, NodeJS.Timeout>();

export async function loadYDocument(roomId: string, doc: Y.Doc): Promise<void> {
  const stored = await YDocument.findOne({ roomId });
  if (stored && stored.content && stored.content.length > 0) {
    Y.applyUpdate(doc, stored.content, 'mongo');
  }
}

export function persistYDocument(
  roomId: string,
  doc: Y.Doc,
  opts: { final?: boolean } = {}
): Promise<void> {
  // A "final" flush (last user left) skips the debounce: no one is around
  // to trigger another write, so it has to happen now.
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
  const update = Y.encodeStateAsUpdate(doc);
  await YDocument.updateOne(
    { roomId },
    { $set: { content: update } },
    { upsert: true }
  );
}
