import { Link } from 'react-router-dom';
import HealthStatus from '../components/HealthStatus';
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
    <div className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-8 px-6 py-10">
      <header className="flex items-center justify-between">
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

      <main className="space-y-4">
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
            ['Authentication & roles', 'done'],
            ['Rooms & invite links', 3],
            ['Live chat + presence', 3],
            ['Collaborative editor (Yjs)', 4],
            ['Timer, notes, reconnection', 5],
            ['Tests, Docker, CI/CD', 6],
          ].map(([label, phase]) => (
            <li key={label as string} className="rounded-lg border border-slate-800 bg-slate-900/60 p-3 text-sm">
              <span className="text-slate-300">{label}</span>
              {phase === 'done' ? (
                <span className="ml-2 text-xs text-emerald-400">✓ shipped</span>
              ) : (
                <span className="ml-2 text-xs text-slate-500">— Phase {phase}</span>
              )}
            </li>
          ))}
        </ul>
      </main>

      <footer className="text-xs text-slate-600">
        Express + Socket.IO + MongoDB · React + Vite + TypeScript
      </footer>
    </div>
  );
}
