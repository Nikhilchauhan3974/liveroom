import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import HealthStatus from '../components/HealthStatus';

/**
 * Post-login home. Phase 2's job: prove the session works end-to-end
 * (cookie → /me) and show the user who they are + their role.
 * Phase 3 replaces the "no rooms yet" empty state with the real room list.
 */
export default function DashboardPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);

  if (!user) return null; // ProtectedRoute guarantees this can't render otherwise

  async function handleLogout() {
    setLoggingOut(true);
    await logout();
    navigate('/login', { replace: true }); // SPA redirect, no reload
  }

  const roleBadge =
    user.role === 'interviewer'
      ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300'
      : 'border-sky-400/40 bg-sky-400/10 text-sky-300';

  return (
    <div className="mx-auto flex min-h-screen max-w-3xl flex-col gap-8 px-6 py-10">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-bold tracking-tight">
          Live<span className="text-emerald-400">Room</span>
        </h1>
        <div className="flex items-center gap-4">
          <HealthStatus />
          <button
            onClick={handleLogout}
            disabled={loggingOut}
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-300 transition hover:border-slate-500 disabled:opacity-60"
          >
            {loggingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </header>

      <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/20 text-lg font-bold text-emerald-300">
            {user.name.slice(0, 2).toUpperCase()}
          </div>
          <div>
            <p className="font-semibold text-slate-100">{user.name}</p>
            <p className="text-sm text-slate-400">{user.email}</p>
          </div>
          <span className={`ml-auto rounded-full border px-3 py-1 text-xs font-medium ${roleBadge}`}>
            {user.role}
          </span>
        </div>
      </section>

      {/* Phase 3: the room list + "create room" / "join room" actions land here */}
      <section className="rounded-2xl border border-dashed border-slate-700 bg-slate-900/30 p-10 text-center">
        <p className="text-sm text-slate-400">
          No rooms yet. <span className="text-slate-500">Room creation &amp; joining arrive in Phase 3.</span>
        </p>
      </section>
    </div>
  );
}
