import { Link } from 'react-router-dom';
import HealthStatus from '../components/HealthStatus';
import Navbar from '../components/Navbar';
import { useAuth } from '../lib/auth';

/**
 * Landing page.
 *  - always shows the live backend status dot
 *  - links shift with auth state: logged in → "Open the app",
 *    logged out → "Sign in / Create account"
 */
export default function HomePage() {
  const { user, initializing } = useAuth();

  return (
    <div className="mx-auto flex min-h-screen max-w-3xl flex-col gap-8 px-6 py-10">
      <Navbar />

      <header className="border-b border-slate-700 bg-slate-900/50 px-6 py-3">
        <h1 className="text-3xl font-bold tracking-tight">
          Live<span className="text-emerald-400">Room</span>
        </h1>
        <div className="flex items-center gap-5">
          <HealthStatus />
          {!initializing &&
            (user ? (
              <Link to="/app" className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400">
                Open the app
              </Link>
            ) : (
              <div className="flex items-center gap-3 text-sm">
                <Link to="/login" className="text-slate-300 hover:text-white hover:underline">
                  Sign in
                </Link>
                <Link to="/signup" className="text-emerald-400 font-medium hover:underline">
                  Create account
                </Link>
              </div>
            ))}
        </div>
      </header>

      <main className="flex-1 space-y-4">
        <h2 className="text-xl font-semibold text-slate-200">
          Real-time technical interviews, in the browser.
        </h2>
        <p className="text-slate-400">
          Live chat, a shared code editor, presence, a timer, and private
          interviewer notes — all synchronized in real time between two
          people in different rooms.
        </p>

        <ul className="grid gap-3 sm:grid-cols-2">
          {[
            ['Authentication & roles', 'shipped'],
            ['Rooms & invite links', 'shipped'],
            ['Live chat + presence', 'shipped'],
            ['Collaborative editor (Yjs)', 'in progress'],
            ['Timer, notes, reconnection', 'in progress'],
            ['Tests, Docker, CI/CD', 'pending'],
          ].map(([label, status]) => (
            <li key={label as string} className="rounded-lg border border-slate-800 bg-slate-900/60 p-3 text-sm">
              <span className="text-slate-300">{label}</span>
              {status === 'shipped' ? (
                <span className="ml-2 text-xs text-emerald-400">✓ shipped</span>
              ) : (
                <span className="ml-2 text-xs text-slate-500">— {status}</span>
              )}
            </li>
          ))}
        </ul>
      </main>

      <footer className="text-xs text-slate-600 border-t border-slate-800 pt-4">
        Express + Socket.IO + MongoDB · React + Vite + TypeScript
      </footer>
    </div>
  );
}