import { useState } from 'react';
import { useAuth } from '../lib/auth';
import Navbar from '../components/Navbar';

export default function DashboardPage() {
  const { user } = useAuth();
  const [filter, setFilter] = useState<'upcoming' | 'pending' | 'completed'>('upcoming');

  if (!user) return null;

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
          <span className={`ml-auto rounded-full border px-3 py-1 text-xs font-medium ${user.role === 'interviewer' ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' : 'border-sky-400/40 bg-sky-400/10 text-sky-300'}`}>
            {user.role}
          </span>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-700 bg-slate-900/50 p-4 mb-6">
        <div className="flex gap-2">
          <button
            className={`rounded-lg border ${filter === 'upcoming' ? 'border-emerald-400 bg-emerald-400/10 text-emerald-300' : 'border-slate-600 text-slate-300 px-3 py-1.5 text-sm transition'} pm-1`}
            onClick={() => setFilter('upcoming')}
          >
            Upcoming
          </button>
          <button
            className={`rounded-lg border ${filter === 'pending' ? 'border-emerald-400 bg-emerald-400/10 text-emerald-300' : 'border-slate-600 text-slate-300 px-3 py-1.5 text-sm transition'} pm-1`}
            onClick={() => setFilter('pending')}
          >
            Pending
          </button>
          <button
            className={`rounded-lg border ${filter === 'completed' ? 'border-emerald-400 bg-emerald-400/10 text-emerald-300' : 'border-slate-600 text-slate-300 px-3 py-1.5 text-sm transition'} pm-1`}
            onClick={() => setFilter('completed')}
          >
            Completed
          </button>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
        <div className="space-y-3" role="list">
          {user.role === 'interviewer' ? renderInterviewerRooms() : renderCandidateRooms()}
        </div>
      </section>
    </div>
  );
}

function renderInterviewerRooms() {
  return (
    <div className="text-slate-400">
      <p>Interviewer rooms will appear here.</p>
    </div>
  );
}

function renderCandidateRooms() {
  return (
    <div className="text-slate-400">
      <p>Candidate rooms will appear here.</p>
    </div>
  );
}