import { useEffect, useState } from 'react';
import { getHealth } from '../lib/api';

type HealthState = 'checking' | 'online' | 'degraded' | 'offline';

/**
 * Pings GET /api/health on mount and shows a colored dot.
 * This is the first end-to-end proof that browser → Express → Mongo
 * is working, and it's the same call Render's health check makes.
 *
 * - 200 "ok"        → online
 * - 503 "degraded"  → server up, but Mongo is not connected
 * - fetch failed    → server not reachable at all
 */
export default function HealthStatus() {
  const [state, setState] = useState<HealthState>('checking');

  useEffect(() => {
    let cancelled = false;
    async function check() {
      try {
        const res = await getHealth();
        if (cancelled) return;
        setState(res.status === 'ok' ? 'online' : 'degraded');
      } catch {
        if (!cancelled) setState('offline');
      }
    }
    check();
    // Poll every 15s while the tab is open so hibernation recovery is visible.
    const t = setInterval(check, 15_000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, []);

  const label =
    state === 'online'
      ? 'Backend online'
      : state === 'checking'
        ? 'Checking backend…'
        : state === 'degraded'
          ? 'Backend up, database not connected'
          : 'Backend offline';
  const dot =
    state === 'online'
      ? 'bg-emerald-400'
      : state === 'degraded'
        ? 'bg-amber-400'
        : state === 'offline'
          ? 'bg-rose-500'
          : 'bg-amber-400 animate-pulse';

  return (
    <div className="flex items-center gap-2 text-sm text-slate-400">
      <span className={`inline-block h-2.5 w-2.5 rounded-full ${dot}`} />
      {label}
    </div>
  );
}
