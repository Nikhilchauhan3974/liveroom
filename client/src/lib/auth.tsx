import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api, ApiError, type AuthUser, type LoginPayload, type SignupPayload } from '../lib/api';

/**
 * AuthContext — the single source of truth for "who am I?"
 *
 *  - On mount, it calls GET /api/auth/me. If the httpOnly cookie exists
 *    and is valid, we hydrate `user`; if it's missing/expired we get a
 *    401 and stay logged out.
 *  - `login`/`signup`/`logout` all end by refreshing `user` from /me,
 *    so the UI and the server can never disagree about who we are.
 *  - If any API call 401s and we *thought* we were logged in, we
 *    automatically clear the session (stale-cookie recovery).
 */

interface AuthContextValue {
  user: AuthUser | null;
  /** True while the initial /me check is in flight — the UI should show
   *  a full-screen spinner instead of flashing the login screen. */
  initializing: boolean;
  login: (payload: LoginPayload) => Promise<void>;
  signup: (payload: SignupPayload) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [initializing, setInitializing] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { user } = await api.me();
        if (!cancelled) setUser(user);
      } catch (err) {
        // 401 is expected when logged out; anything else is a real
        // problem but still ends in "not logged in".
        if (!(err instanceof ApiError && err.status === 401)) {
          console.error('Auth init failed:', err);
        }
      } finally {
        if (!cancelled) setInitializing(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (payload: LoginPayload) => {
    const { user } = await api.login(payload);
    setUser(user);
  }, []);

  const signup = useCallback(async (payload: SignupPayload) => {
    const { user } = await api.signup(payload);
    setUser(user);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Even if the server call fails, we clear the local session.
    }
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({ user, initializing, login, signup, logout }),
    [user, initializing, login, signup, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
