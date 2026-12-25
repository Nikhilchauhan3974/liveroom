import { Link } from 'react-router-dom';
import {
  CalendarClock,
  Code2,
  Mic,
  MonitorUp,
  Video,
  Clock,
  Lock,
  MessageSquare,
  CheckCircle2,
} from 'lucide-react';
import HealthStatus from '../components/HealthStatus';
import Navbar from '../components/Navbar';
import { useAuth } from '../lib/auth';

/**
 * Landing page — modern dark hero, live backend health indicator, and
 * every feature card reflects what is actually shipped (no placeholders).
 */
export default function HomePage() {
  const { user, initializing } = useAuth();

  const features = [
    {
      icon: <CalendarClock size={18} />,
      title: 'Smart scheduling',
      body: 'Schedule interviews with date, time, duration and eligibility rules — candidates join by invite code or email match.',
    },
    {
      icon: <Code2 size={18} />,
      title: 'Collaborative editor',
      body: 'A shared code editor synced in real time with JavaScript, TypeScript, Python, Java and C++ support.',
    },
    {
      icon: <MessageSquare size={18} />,
      title: 'Live chat & presence',
      body: 'Real-time chat with full history, plus a presence roster showing exactly who is in the room right now.',
    },
    {
      icon: <Clock size={18} />,
      title: 'Shared interview timer',
      body: 'One synchronized timer the interviewer controls — start, pause and reset from both sides of the call.',
    },
    {
      icon: <Video size={18} />,
      title: 'Eligibility requirements',
      body: 'Set camera, audio and screen-share requirements per room; everyone sees what is expected before starting.',
    },
    {
      icon: <Lock size={18} />,
      title: 'Private notes & rating',
      body: 'Interviewer-only notes and a 1–5 rating, encrypted at rest and never shown to the candidate.',
    },
    {
      icon: <MonitorUp size={18} />,
      title: 'Screen share ready',
      body: 'Built for live sessions: the room UI keeps code, chat, timer and notes in one split-pane workspace.',
    },
    {
      icon: <Mic size={18} />,
      title: 'Request-to-start',
      body: 'Candidates signal they are ready; interviewers get a live alert and one-click start approval.',
    },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="bg-gradient-to-b from-slate-900 via-slate-950 to-slate-950">
        <Navbar />

        {/* Hero */}
        <section className="mx-auto max-w-5xl px-6 pt-20 pb-14 text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-4 py-1.5 text-xs font-medium text-emerald-300">
            <CheckCircle2 size={14} /> Real-time technical interview platform
          </span>
          <h1 className="mt-6 text-4xl font-bold tracking-tight sm:text-5xl">
            Interview in the <span className="text-emerald-400">same room</span>,<br />
            wherever you are.
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-slate-400">
            LiveRoom gives interviewers and candidates a shared, synchronized
            workspace: code editor, chat, timer, notes — everything a real
            technical interview needs, in one browser tab.
          </p>

          <div className="mt-8 flex items-center justify-center gap-4">
            {initializing ? (
              <span className="text-sm text-slate-500">Loading…</span>
            ) : user ? (
              <Link
                to="/app"
                className="rounded-lg bg-emerald-500 px-6 py-3 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400"
              >
                Open your dashboard
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="rounded-lg bg-emerald-500 px-6 py-3 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400"
                >
                  Sign in
                </Link>
                <Link
                  to="/signup"
                  className="rounded-lg border border-slate-600 px-6 py-3 text-sm font-semibold text-slate-200 transition hover:border-slate-400"
                >
                  Create account
                </Link>
              </>
            )}
          </div>

          <div className="mt-8 flex items-center justify-center gap-3 text-xs text-slate-500">
            <span>Backend status:</span>
            <HealthStatus />
          </div>
        </section>

        {/* Feature grid — every card is shipped, none are placeholders */}
        <section className="mx-auto max-w-5xl px-6 pb-20">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {features.map((f) => (
              <div key={f.title} className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5">
                <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-400/10 text-emerald-300">
                  {f.icon}
                </div>
                <h3 className="text-sm font-semibold text-slate-100">{f.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{f.body}</p>
              </div>
            ))}
          </div>
        </section>
      </div>

      <footer className="border-t border-slate-800/60 py-6 text-center text-xs text-slate-600">
        Express 5 · Socket.IO · MongoDB · React + Vite + TypeScript
      </footer>
    </div>
  );
}
