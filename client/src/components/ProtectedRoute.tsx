import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth';

/**
 * Route guard for authenticated pages.
 *
 * - `initializing` true  → full-screen spinner (NOT a redirect! otherwise
 *   an already-logged-in user would see the login page flash for a
 *   moment while /me resolves — the classic "auth flicker" bug).
 * - logged out           → /login, remembering where you came from so
 *   the post-login redirect lands on the right page.
 */
export default function ProtectedRoute() {
  const { user, initializing } = useAuth();
  const location = useLocation();

  if (initializing) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="flex items-center gap-3 text-slate-400">
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-slate-500 border-t-emerald-400" />
          Checking your session…
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  return <Outlet />;
}
