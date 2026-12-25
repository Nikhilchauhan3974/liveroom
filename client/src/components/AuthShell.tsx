import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Clock3 } from 'lucide-react';

/** Shared chrome for /login and /signup: consistent layout + back link. */
export default function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-6 py-10 bg-slate-950 text-slate-100">
      <Link to="/" className="mb-8 text-2xl font-bold tracking-tight">
        Live<span className="text-emerald-400">Room</span>
      </Link>
      <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
        <h1 className="text-lg font-semibold text-slate-100">{title}</h1>
        <p className="mt-1 text-sm text-slate-400">{subtitle}</p>
        <div className="mt-5">{children}</div>
      </div>
      <div className="mt-5 flex items-start gap-2 rounded-lg border border-slate-800 bg-slate-900/40 p-3 text-xs text-slate-500">
        <Clock3 size={14} className="mt-0.5 shrink-0" />
        <span>
          Running on Render's free plan? The first request after 15 idle minutes
          can take up to ~50 seconds while the instance wakes up. If a request
          seems to hang, just retry — it will go through.
        </span>
      </div>
    </div>
  );
}
