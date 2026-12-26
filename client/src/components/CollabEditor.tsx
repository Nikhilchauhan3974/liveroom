import { useEffect, useRef, useState } from 'react';
import * as monaco from 'monaco-editor';
// Vite `?worker` import: bundle Monaco's web worker locally (offline-safe,
// no CDN hop). Typed by vite/client.
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import * as Y from 'yjs';
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness';
import { MonacoBinding } from 'y-monaco';
import { getSocket } from '../lib/socket';

/**
 * Serve the Monaco language-service worker from our own bundle instead of
 * the CDN default. Typed as a cast so we don't rely on a global Window
 * augmentation that `monaco-editor` doesn't ship.
 */
(self as { MonacoEnvironment?: monaco.Environment }).MonacoEnvironment = {
  getWorker: () => {
    try {
      return new EditorWorker();
    } catch {
      // Fallback stub worker so an unhandled rejection never crashes the room.
      const blob = new Blob(
        ['console.warn("[Monaco] Editor worker unavailable, using stub.");'],
        { type: 'application/javascript' },
      );
      return new Worker(URL.createObjectURL(blob));
    }
  },
};

interface Peer {
  clientId: number;
  name: string;
  color: string;
}

/** Stable, readable color per user so remote cursors are distinguishable. */
function colorFor(userId: string): string {
  const hash = Array.from(userId).reduce((h, c) => h + c.charCodeAt(0), 7);
  return `hsl(${(hash * 47) % 360}, 85%, 62%)`;
}

/** Normalize the wire value (Uint8Array | ArrayBuffer | null) to a usable Uint8Array. */
function asBytes(v: unknown): Uint8Array | null {
  if (!v) return null;
  if (v instanceof Uint8Array) return v;
  return new Uint8Array(v as ArrayBuffer);
}

interface CollabEditorProps {
  roomId: string;
  userId: string;
  userName: string;
  /** Language the room is currently in; remote `code:language` events switch it. */
  initialLanguage?: string;
  /** Called when the active language changes (locally or from a peer). */
  onLanguageChange?: (language: string) => void;
}

/**
 * Shared code editor — Yjs CRDT over the app's ONE Socket.IO connection.
 *
 * Why hand-rolled and not `y-socket.io`? The published client provider is
 * URL-based: it opens its OWN socket. Our server relay instead keys every
 * Yjs event off the shared, cookie-authenticated socket (the same one that
 * does chat/presence). So we drive the y-protocols sync protocol directly:
 *
 *   Monaco ⇄ y-monaco (MonacoBinding) ⇄ Y.Text
 *     every keystroke → local Y update → `sync-update`
 *     remote Y updates → Monaco edits (cursors tracked via relative positions)
 *   Y.Text ⇄ this component ⇄ shared socket ⇄ server relay
 *     `sync-step-1`     state vector → server replies with updates we're missing
 *     `sync-update`     CRDT delta  → applied + fanned out to the rest of the room
 *     `awareness-update`  cursor/selection (never persisted)
 *
 * Reconnection (quality requirement #7): the Y.Doc + Awareness live for the
 * whole mount, so nothing typed is lost when the socket drops. On 'connect'
 * we re-join the room and re-run the handshake: send our state vector (fetch
 * what we missed) AND push our full state (send what they missed) — CRDT
 * merge makes both idempotent, so the two sides converge exactly.
 */
export default function CollabEditor({ roomId, userId, userName, initialLanguage = 'javascript', onLanguageChange }: CollabEditorProps) {
  const [status, setStatus] = useState<'connecting' | 'live' | 'syncing' | 'offline'>('connecting');
  const [peers, setPeers] = useState<Peer[]>([]);
  const editorElRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const socket = getSocket();
    let disposed = false;
    let editor: monaco.editor.IStandaloneCodeEditor | null = null;
    let binding: MonacoBinding | null = null;

    // ---- One CRDT doc + one awareness for the lifetime of this mount.
    //      They survive disconnect/reconnect, which is what preserves edits.
    const doc = new Y.Doc();
    const awareness = new Awareness(doc);
    const ytext = doc.getText('code');

    // Advertise ourselves so peers render our name + color on the cursor.
    // y-monaco adds 'selection' on top of these two fields.
    awareness.setLocalStateField('userName', userName);
    awareness.setLocalStateField('userColor', colorFor(userId));

    // ---- Monaco model, bound to the Y.Text content.
    const model = monaco.editor.createModel(ytext.toString(), initialLanguage);

    /** Switch the shared language (peer sent `code:language`). */
    function onCodeLanguage(payload: { roomId: string; language: string }) {
      if (disposed || payload.roomId !== roomId) return;
      if (model.getLanguageId() !== payload.language) {
        monaco.editor.setModelLanguage(model, payload.language);
      }
      onLanguageChange?.(payload.language);
    }
    socket.on('code:language', onCodeLanguage);

    /**
     * Lightweight fallback channel: when Yjs is a beat behind (or the doc
     * was just loaded from the server), the peer's debounced FULL code text
     * lands here. Applied through the shared Monaco model so the y-monaco
     * binding keeps every remote cursor/selection anchored correctly —
     * we never replace the model or touch the local cursor.
     */
    let applyingRemoteCode = false;
    function onRemoteCode(payload: { roomId?: string; code?: string; language?: string }) {
      if (disposed || payload?.roomId !== roomId || typeof payload.code !== 'string') return;
      if (payload.code === ytext.toString()) return; // already converged via CRDT
      applyingRemoteCode = true;
      try {
        if (payload.language && payload.language !== model.getLanguageId()) {
          monaco.editor.setModelLanguage(model, payload.language);
        }
        model.setValue(payload.code);
      } finally {
        // Short lock so the binding's resulting doc update isn't re-emitted
        // back over the wire (the origin check below handles the Y-side).
        applyingRemoteCode = false;
      }
    }
    socket.on('code:update', onRemoteCode);

    /**
     * Debounced (~100ms) full-text mirror of local edits over `code:update`.
     * This guarantees code always syncs even if the Yjs handshake is still
     * in flight. The server persists it to the room row and relays it to
     * the other socket; both paths converge on the same text, so the CRDT
     * merge later is a no-op.
     */
    let codeSyncTimer: ReturnType<typeof setTimeout> | null = null;
    function scheduleCodeSync() {
      if (codeSyncTimer) clearTimeout(codeSyncTimer);
      codeSyncTimer = setTimeout(() => {
        codeSyncTimer = null;
        if (disposed || !socket.connected) return;
        socket.emit('code:update', {
          roomId,
          code: ytext.toString(),
          language: model.getLanguageId(),
        });
      }, 100);
    }

    /** Push every locally-made Y update to the room. */
    function onDocUpdate(update: Uint8Array, origin: unknown) {
      // origin !== 'local' means we just APPLIED a remote/sync update;
      // re-emitting it would loop. Only local edits travel the wire.
      if (origin !== 'local') return;
      // Suppress while we're applying the peer's fallback text locally —
      // otherwise we'd bounce the same code back to them (infinite loop).
      if (applyingRemoteCode) return;
      if (socket.connected) socket.emit('sync-update', update);
      // Mirror local edits over the fallback channel too (debounced), so
      // the peer sees text even before the Yjs handshake has converged.
      scheduleCodeSync();
    }
    doc.on('update', onDocUpdate);

    /** Apply a peer's CRDT delta that the server fanned out to us. */
    function onSyncUpdate(raw: unknown) {
      const buf = asBytes(raw);
      if (buf && buf.byteLength > 0) Y.applyUpdate(doc, buf, 'remote');
    }
    socket.on('sync-update', onSyncUpdate);

    /** Apply a peer's cursor/selection change. */
    function onAwarenessUpdate(payload: { update: Uint8Array; states: number[] }) {
      applyAwarenessUpdate(awareness, payload.update, 'remote');
    }
    socket.on('awareness-update', onAwarenessUpdate);

    /** Broadcast our own cursor/selection changes. */
    function onAwarenessChange(args: [
      { added: number[]; updated: number[]; removed: number[] },
      unknown,
    ]) {
      const [changes] = args;
      const affected = [...changes.added, ...changes.updated, ...changes.removed];
      if (affected.length === 0) return;
      if (socket.connected) {
        socket.emit('awareness-update', {
          update: encodeAwarenessUpdate(awareness, affected, awareness.states),
          states: affected,
        });
      }
    }
    awareness.on('change', onAwarenessChange);

    /** Presence list for the "who's here" UI. */
    function renderPeers() {
      const states = awareness.getStates();
      setPeers(
        Array.from(states.entries())
          .filter(([cid, s]) => cid !== doc.clientID && s != null)
          .map(([cid, s]) => ({
            clientId: cid,
            name: (s as { userName?: string }).userName ?? `Guest ${cid}`,
            color: (s as { userColor?: string }).userColor ?? colorFor(String(cid)),
          })),
      );
    }
    awareness.on('change', renderPeers);
    renderPeers();

    /**
     * The sync handshake. `sync-step-1` fetches what we're missing; then we
     * push our full state so the room (and the Mongo-backed server doc) gets
     * anything we edited while offline. Both directions are CRDT-idempotent.
     */
    function handshake() {
      socket.emit('sync-step-1', Y.encodeStateVector(doc), (raw: unknown) => {
        if (disposed) return;
        const missing = asBytes(raw);
        if (missing && missing.byteLength > 0) Y.applyUpdate(doc, missing, 'sync');
        socket.emit('sync-update', Y.encodeStateAsUpdate(doc));
        setStatus('live');
      });
    }

    /** Create the editor + binding once, on first successful join. */
    function attachEditor() {
      if (disposed || !editorElRef.current || editor) return;
      editor = monaco.editor.create(editorElRef.current, {
        model,
        theme: 'vs-dark',
        fontSize: 14,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        wordWrap: 'on',
        automaticLayout: true,
      });
      // Monaco ⇄ Y.Text, with awareness-driven remote cursor decorations.
      binding = new MonacoBinding(ytext, model, new Set([editor]), awareness);
    }

    /** Join the room FIRST (server sets socket.data.room — the key the Yjs
     *  relay looks up under), then open the editor channel + handshake. */
    socket.emit('join-room', roomId, (res: { ok?: boolean; error?: string }) => {
      if (disposed || !res?.ok) {
        setStatus('offline');
        return;
      }
      attachEditor();
      setStatus('syncing');
      handshake();
      // Seed the fallback channel with the current text so a late-joining
      // peer converges fast even before the Yjs handshake completes.
      scheduleCodeSync();
    });

    // ---- Reconnection: socket.io reconnects automatically (exponential
    //      backoff). The doc kept our edits; here we just re-sync.
    socket.on('connect', () => {
      if (disposed) return;
      setStatus('syncing');
      socket.emit('join-room', roomId, (res: { ok?: boolean }) => {
        if (!disposed && res?.ok) handshake();
      });
    });

    socket.on('disconnect', () => {
      if (disposed) return;
      setStatus('offline');
      setPeers([]);
    });

    return () => {
      disposed = true;
      if (codeSyncTimer) clearTimeout(codeSyncTimer);
      socket.emit('yjs-leave-room', roomId);
      socket.off('sync-update', onSyncUpdate);
      socket.off('code:update', onRemoteCode);
      socket.off('awareness-update', onAwarenessUpdate);
      socket.off('code:language', onCodeLanguage);
      awareness.off('change', onAwarenessChange);
      awareness.off('change', renderPeers);
      doc.off('update', onDocUpdate);
      // Tell the room we're gone so peers drop our cursor.
      removeAwarenessStates(awareness, [doc.clientID], 'cleanup');
      socket.emit('awareness-update', {
        update: encodeAwarenessUpdate(awareness, [doc.clientID], awareness.states),
        states: [doc.clientID],
      });
      binding?.destroy();
      editor?.dispose();
      model.dispose();
      awareness.destroy();
      doc.destroy();
      setPeers([]);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, initialLanguage]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-medium text-slate-300">Collaborative Editor</h2>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs ${
              status === 'live'
                ? 'bg-emerald-500/15 text-emerald-300'
                : status === 'offline'
                  ? 'bg-rose-500/15 text-rose-300'
                  : 'bg-amber-500/15 text-amber-300'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                status === 'live'
                  ? 'bg-emerald-400'
                  : status === 'offline'
                    ? 'bg-rose-400'
                    : 'animate-pulse bg-amber-400'
              }`}
            />
            {status === 'live' ? 'Synced' : status === 'offline' ? 'Reconnecting…' : 'Syncing…'}
          </span>
        </div>
        {/* Presence: who else is here, with their cursor color. */}
        <div className="flex items-center gap-1.5">
          {peers.length === 0 ? (
            <span className="text-xs text-slate-500">Waiting for peer…</span>
          ) : (
            peers.map((p) => (
              <span
                key={p.clientId}
                title={p.name}
                className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-800 px-2 py-0.5 text-xs text-slate-300"
              >
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: p.color }} />
                {p.name}
              </span>
            ))
          )}
        </div>
      </div>
      <div ref={editorElRef} className="min-h-0 flex-1" />
    </div>
  );
}
