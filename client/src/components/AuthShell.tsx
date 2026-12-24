import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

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
    <div className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-6 py-10">
      <Link to="/" className="mb-8 text-2xl font-bold tracking-tight">
        Live<span className="text-emerald-400">Room</span>
      </Link>
      <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
        <h1 className="text-lg font-semibold text-slate-100">{title}</h1>
        <p className="mt-1 text-sm text-slate-400">{subtitle}</p>
        <div className="mt-5">{children}</div>
      </div>
    </div>
  );
}
