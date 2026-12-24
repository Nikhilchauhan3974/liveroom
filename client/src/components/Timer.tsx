import { useEffect, useState, useCallback } from 'react';
import { roomsApi, type TimerState, ApiError } from '../lib/api';
import { getSocket } from '../lib/socket';

interface TimerProps {
  roomId: string;
  isInterviewer: boolean;
}

/**
 * Shared interview timer — the SERVER is the source of truth.
 *
 * While running, elapsed = (now - startedAt) + pausedMs, so any client
 * (including one that just reconnected) computes the same value from the
 * same two fields. Local state only drives the 1-second re-render.
 *
 * Only the interviewer can start/stop/reset; candidates just watch. Every
 * change is broadcast over the shared socket so both sides stay in step.
 */
export default function Timer({ roomId, isInterviewer }: TimerProps) {
  const [timer, setTimer] = useState<TimerState>({ isRunning: false, startedAt: null, pausedMs: 0 });
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Fetch the current timer state (called on mount and on reconnect). */
  const refresh = useCallback(async () => {
    try {
      const { timer } = await roomsApi.getTimer(roomId);
      setTimer(timer);
      setError(null);
    } catch {
      // non-fatal: the timer simply stays at its last known value
    }
  }, [roomId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Re-sync after a network drop (the socket reconnect is the trigger).
  useEffect(() => {
    const socket = getSocket();
    const onConnect = () => refresh();
    socket.on('connect', onConnect);
    return () => {
      socket.off('connect', onConnect);
    };
  }, [refresh]);

  // Broadcast a change to peers after a successful control action.
  const apply = useCallback(
    (next: TimerState) => {
      setTimer(next);
      const socket = getSocket();
      if (socket.connected) socket.emit('timer-update', { roomId, timer: next });
    },
    [roomId]
  );

  const handle = useCallback(
    async (action: 'start' | 'stop' | 'reset') => {
      if (!isInterviewer || busy) return;
      setBusy(true);
      setError(null);
      try {
        const res =
          action === 'start'
            ? await roomsApi.timerStart(roomId)
            : action === 'stop'
              ? await roomsApi.timerStop(roomId)
              : await roomsApi.timerReset(roomId);
        apply(res.timer);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Timer update failed');
      } finally {
        setBusy(false);
      }
    },
    [isInterviewer, busy, roomId, apply]
  );

  // Tick once a second while running (only to re-render; no state drift).
  useEffect(() => {
    if (!timer.isRunning) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [timer.isRunning]);

  // Peers send timer updates over the socket — adopt them.
  useEffect(() => {
    const socket = getSocket();
    const onUpdate = (payload: { roomId: string; timer?: TimerState }) => {
      if (payload.roomId === roomId && payload.timer) setTimer(payload.timer);
    };
    socket.on('timer-update', onUpdate);
    return () => {
      socket.off('timer-update', onUpdate);
    };
  }, [roomId]);

  const elapsedMs = timer.isRunning && timer.startedAt
    ? now - new Date(timer.startedAt).getTime() + timer.pausedMs
    : timer.pausedMs;

  function fmt(ms: number): string {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  }

  return (
    <div className="flex items-center gap-2">
      <span className="font-mono text-sm tabular-nums text-slate-100" aria-live="off">
        {fmt(elapsedMs)}
      </span>
      {isInterviewer ? (
        <div className="flex items-center gap-1">
          {timer.isRunning ? (
            <button
              type="button"
              onClick={() => handle('stop')}
              disabled={busy}
              className="rounded px-2 py-0.5 text-xs font-medium text-amber-300 hover:bg-amber-500/10 disabled:opacity-50"
            >
              Pause
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handle('start')}
              disabled={busy}
              className="rounded px-2 py-0.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-50"
            >
              {elapsedMs > 0 ? 'Resume' : 'Start'}
            </button>
          )}
          <button
            type="button"
            onClick={() => handle('reset')}
            disabled={busy}
            className="rounded px-2 py-0.5 text-xs font-medium text-slate-400 hover:bg-slate-700 disabled:opacity-50"
          >
            Reset
          </button>
        </div>
      ) : null}
      {error ? <span className="text-xs text-rose-400">{error}</span> : null}
    </div>
  );
}