import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { ApiError } from '../lib/api';
import AuthShell from '../components/AuthShell';
import { Field, TextInput, PrimaryButton, ErrorBanner } from '../components/form';

/**
 * Login.
 *
 * Field-level validation (empty fields, email shape, password length)
 * happens client-side for instant feedback; the *authoritative* checks
 * live in the Zod validators on the server. We surface server errors
 * by status so the user gets a useful message instead of "Request failed".
 */
export default function LoginPage() {
  const { login, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/app';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // If we're already logged in (e.g. back button into /login), go home.
  if (user) {
    return (
      <div className="flex min-h-screen items-center justify-center text-slate-400">
        Already logged in as {user.name}… <button className="ml-2 text-emerald-400" onClick={() => navigate('/app')}>Go to app</button>
      </div>
    );
  }

  function validate(): boolean {
    const fe: typeof fieldErrors = {};
    if (!email.trim()) fe.email = 'Email is required';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fe.email = 'Enter a valid email';
    if (!password) fe.password = 'Password is required';
    setFieldErrors(fe);
    return Object.keys(fe).length === 0;
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setServerError(null);
    if (!validate()) return;
    setSubmitting(true);
    try {
      await login({ email: email.trim(), password });
      navigate(from, { replace: true }); // land where the guard sent us
    } catch (err) {
      setServerError(
        err instanceof ApiError && err.status === 429
          ? 'Too many failed attempts — the login is rate-limited. Try again in a few minutes.'
          : err instanceof ApiError
            ? err.message
            : 'Could not sign you in. Check your connection.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell title="Welcome back" subtitle="Sign in to continue to LiveRoom.">
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {serverError ? <ErrorBanner message={serverError} /> : null}

        <Field label="Email" error={fieldErrors.email}>
          <TextInput
            type="email"
            value={email}
            autoComplete="email"
            placeholder="you@example.com"
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={!!fieldErrors.email}
          />
        </Field>

        <Field label="Password" error={fieldErrors.password}>
          <TextInput
            type="password"
            value={password}
            autoComplete="current-password"
            placeholder="••••••••"
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={!!fieldErrors.password}
          />
        </Field>

        <PrimaryButton type="submit" loading={submitting}>
          {submitting ? 'Signing in…' : 'Sign in'}
        </PrimaryButton>
      </form>

      <p className="mt-5 text-center text-sm text-slate-400">
        No account?{' '}
        <Link to="/signup" className="font-medium text-emerald-400 hover:underline">
          Create one
        </Link>
      </p>
    </AuthShell>
  );
}
