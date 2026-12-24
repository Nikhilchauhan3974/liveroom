import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';

/**
 * Tiny form primitives with consistent styling, used by both
 * auth pages. Keeping them in one file means the error/loading
 * states look the same everywhere (quality requirement: consistent
 * loading, empty and error states).
 */

export function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string | null;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-slate-300">{label}</span>
      {children}
      {error ? <span className="mt-1 block text-xs text-rose-400">{error}</span> : null}
    </label>
  );
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={`w-full rounded-lg border bg-slate-900 px-3 py-2.5 text-sm outline-none transition placeholder:text-slate-500 focus:ring-2 ${
        props.className ?? 'border-slate-700 focus:border-emerald-400 focus:ring-emerald-400/30'
      }`}
    />
  );
}

export function SelectInput(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={`w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm outline-none transition focus:ring-2 focus:border-emerald-400 focus:ring-emerald-400/30 ${props.className ?? ''}`}
    />
  );
}

/** Full-width button with a built-in loading spinner — every async
 *  action in the app goes through this, so "loading states" exist
 *  by construction instead of by memory. */
export function PrimaryButton({
  loading,
  children,
  ...rest
}: InputHTMLAttributes<HTMLButtonElement> & { loading?: boolean; children: ReactNode }) {
  return (
    <button
      {...(rest as React.ButtonHTMLAttributes<HTMLButtonElement>)}
      disabled={loading}
      className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {loading ? (
        <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-slate-900/40 border-t-slate-900" />
      ) : null}
      {children}
    </button>
  );
}

/** Server error banner (401/409/429 messages). */
export function ErrorBanner({ message }: { message: string }) {
  return (
    <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-sm text-rose-300">
      {message}
    </div>
  );
}
