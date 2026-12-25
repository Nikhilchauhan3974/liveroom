import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { ApiError } from '../lib/api';
import AuthShell from '../components/AuthShell';
import { Field, TextInput, PrimaryButton, ErrorBanner } from '../components/form';

type Role = 'interviewer' | 'candidate';

/**
 * Signup with a segmented role toggle (interviewer / candidate).
 *
 * `role` is captured at signup time. (A more production-grade system
 * would add a separate admin-controlled promotion flow instead of
 * letting anyone self-claim "interviewer", but that's out of scope
 * for this project.)
 */
export default function SignupPage() {
  const { signup, user } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>('candidate');
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; email?: string; password?: string }>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (user) {
    return (
      <div className="flex min-h-screen items-center justify-center text-slate-400">
        Already logged in as {user.name}… <button className="ml-2 text-emerald-400" onClick={() => navigate('/app')}>Go to app</button>
      </div>
    );
  }

  function validate(): boolean {
    const fe: typeof fieldErrors = {};
    if (name.trim().length < 2) fe.name = 'Name must be at least 2 characters';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fe.email = 'Enter a valid email';
    if (password.length < 8) fe.password = 'Password must be at least 8 characters';
    setFieldErrors(fe);
    return Object.keys(fe).length === 0;
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setServerError(null);
    if (!validate()) return;
    setSubmitting(true);
    try {
      await signup({ name: name.trim(), email: email.trim(), password, role });
      navigate('/app', { replace: true });
    } catch (err) {
      setServerError(
        err instanceof ApiError && err.status === 409
          ? 'An account with this email already exists — try signing in instead.'
          : err instanceof ApiError
            ? err.message
            : 'Could not create your account. Check your connection.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell title="Create your account" subtitle="Pick the role you'll be using LiveRoom for.">
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {serverError ? <ErrorBanner message={serverError} /> : null}

        <Field label="I'm joining as" error={null}>
          {/* Segmented role toggle */}
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Role">
            {(['candidate', 'interviewer'] as Role[]).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRole(r)}
                aria-pressed={role === r}
                className={`rounded-lg border px-3 py-2.5 text-sm font-medium transition ${
                  role === r
                    ? 'border-emerald-400 bg-emerald-400/10 text-emerald-300'
                    : 'border-slate-700 bg-slate-900 text-slate-400 hover:border-slate-500'
                }`}
              >
                {r === 'candidate' ? 'Candidate' : 'Interviewer'}
              </button>
            ))}
          </div>
        </Field>

        <Field label="Name" error={fieldErrors.name}>
          <TextInput
            value={name}
            autoComplete="name"
            placeholder="Ada Lovelace"
            onChange={(e) => setName(e.target.value)}
            aria-invalid={!!fieldErrors.name}
          />
        </Field>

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
            autoComplete="new-password"
            placeholder="At least 8 characters"
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={!!fieldErrors.password}
          />
        </Field>

        <PrimaryButton type="submit" loading={submitting}>
          {submitting ? 'Creating account…' : 'Create account'}
        </PrimaryButton>
      </form>

      <p className="mt-5 text-center text-sm text-slate-400">
        Already have an account?{' '}
        <Link to="/login" className="font-medium text-emerald-400 hover:underline">
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}
