import { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { logOut } from '../lib/api';

export default function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [loggingOut, setLoggingOut] = useState(false);
  const isAtRoot = location.pathname === '/login' || location.pathname === '/';

  if (!user) {
    // Show unauthenticated navbar (login/signup calls to action)
    return (
      <nav className="border-b border-slate-700 bg-slate-900/50 px-6 py-3 flex items-center justify-between max-w-7xl mx-auto">
        <div className="flex items-center gap-3">
          <a
            href="/"
            className="font-bold text-slate-100 hover:text-emerald-400 transition"
            onClick={() => navigate('/')}
          >
            <span className="text-emerald-400">Live</span><span className="text-slate-300">Room</span>
          </a>
        </div>
        <div className="flex items-center gap-4">
          <a
            href="/login"
            className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:border-slate-500 transition"
          >
            Sign In
          </a>
          <a
            href="/signup"
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 transition"
          >
            Sign Up
          </a>
        </div>
      </nav>
    );
  }

  // Authenticated user navbar
  return (
    <nav className="border-b border-slate-700 bg-slate-900/50 px-6 py-3 flex items-center justify-between max-w-7xl mx-auto">
      <div className="flex items-center gap-3">
        <a
          href="/"
          className="font-bold text-slate-100 hover:text-emerald-400 transition"
          onClick={() => navigate('/')}
        >
          <span className="text-emerald-400">Live</span><span className="text-slate-300">Room</span>
        </a>
      </div>
      <div className="flex items-center gap-4">
        <span
          className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:border-slate-500 transition"
        >
          {user.name}
        </span>
        <span
          className={`rounded-full border px-3 py-1 text-xs font-medium ${user.role === 'interviewer' ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' : 'border-sky-400/40 bg-sky-400/10 text-sky-300'}`}
        >
          {user.role}
        </span>
        <button
          onClick={() => {
            setLoggingOut(true);
            logout().then(() => {
              setLoggingOut(false);
              navigate('/login', { replace: true });
            });
          }}
          disabled={loggingOut}
          className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:border-slate-500 transition disabled:opacity-60"
        >
          {loggingOut ? 'Signing out…' : 'Sign out'}
        </button>
      </div>
    </nav>
  );
}