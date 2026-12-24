import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { logOut } from '../lib/api';
import Navbar from '../components/Navbar';
import HealthStatus from '../components/HealthStatus';

/**
 * Post-login home. Shows the user who they are + their role, and
 * their room list with filter tabs for Upcoming / Pending / Completed.
 */
export default function DashboardPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);

  if (!user) return null; // ProtectedRoute guarantees this can't render otherwise

  async function handleLogout() {
    setLoggingOut(true);
    await logout();
    setLoggingOut(false);
    navigate('/login', { replace: true }); // SPA redirect, no reload
  }

  const roleBadge =
    user.role === 'interviewer'
      ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300'
      : 'border-sky-400/40 bg-sky-400/10 text-sky-300';

  return (
    <div className="mx-auto flex min-h-screen max-w-3xl flex-col gap-8 px-6 py-10">
      <Navbar />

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

      {/* Filter tabs: Upcoming / Pending / Completed */}
      <section className="rounded-2xl border border-slate-700 bg-slate-900/50 p-4 mb-6">
        <div className="flex gap-2">
          <button
            className={`rounded-lg border ${isTabActive('upcoming') ? 'border-emerald-400 bg-emerald-400/10 text-emerald-300' : 'border-slate-600 text-slate-300 px-3 py-1.5 text-sm transition'} pm-1`}
            onClick={() => setFilter('upcoming')}
          >
            Upcoming
          </button>
          <button
            className={`rounded-lg border ${isTabActive('pending') ? 'border-emerald-400 bg-emerald-400/10 text-emerald-300' : 'border-slate-600 text-slate-300 px-3 py-1.5 text-sm transition'} pm-1`}
            onClick={() => setFilter('pending')}
          >
            Pending
          </button>
          <button
            className={`rounded-lg border ${isTabActive('completed') ? 'border-emerald-400 bg-emerald-400/10 text-emerald-300' : 'border-slate-600 text-slate-300 px-3 py-1.5 text-sm transition'} pm-1`}
            onClick={() => setFilter('completed')}
          >
            Completed
          </button>
        </div>
      </section>

      {/* Room list based on filter */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
        <div className="space-y-3" role="list">
          {user.role === 'interviewer' ? renderInterviewerRooms() : renderCandidateRooms()}
        </div>
      </section>
    </div>
  );
}

function isTabActive(tab: string): boolean {
  return false;
}

function renderInterviewerRooms() {
  // In a full implementation, we'd fetch filtered rooms from the API
  // For now, show the loading state
  return (
    <div className="text-slate-400">
      <p>Interviewer rooms will appear here.</p>
    </div>
  );
}

function renderCandidateRooms() {
  // In a full implementation, we'd fetch filtered rooms from the API
  // For now, show the loading state
  return (
    <div className="text-slate-400">
      <p>Candidate rooms will appear here.</p>
    </div>
  );
}