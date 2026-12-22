import type {
  AuthResponse,
  LoginInput,
  RegisterInput,
  UserDto,
  WorkspaceDto,
} from '@taskflow/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { flushSync } from 'react-dom';
import { useNavigate } from 'react-router';
import { useToast } from '../../components/ui/Toaster';
import { useI18n } from '../../i18n/I18nProvider';
import { api, refreshSession, waitForPendingRefresh } from '../../lib/api-client';
import {
  clearSession,
  commitSession,
  getSession,
  patchSessionUser,
  startAuthSync,
  subscribeSession,
  subscribeSessionEnd,
} from '../../lib/auth-session';
import { loginPath, safeNextPath } from '../../lib/navigation';
import { clearMutations } from '../../lib/mutation-registry';
import { queryKeys } from '../../lib/query-keys';

/** Upper bound for waiting on a pending refresh at logout; a late result is harmless (epoch). */
const PENDING_REFRESH_WAIT_MS = 3000;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export type AuthStatus = 'loading' | 'authenticated' | 'guest';

export interface AuthContextValue {
  status: AuthStatus;
  user: UserDto | null;
  login: (input: LoginInput) => Promise<UserDto>;
  /** The register page passes the guest's current locale in `input.locale` (US-I18N-01 AC3). */
  register: (input: RegisterInput) => Promise<UserDto>;
  /** `POST /auth/demo-login` (only offered when `GET /config` says `demoMode`). */
  demoLogin: (next?: string | null) => Promise<UserDto>;
  /** `next` (same-origin path) is appended to the login URL so the user can come back after signing in. */
  logout: (next?: string | null) => Promise<void>;
  /** True after the user pressed "log out": the guard then goes to a plain `/login`. */
  loggedOutByUser: boolean;
  /** Where the guest-only guard sends the user after a demo login; `null` for the usual target. */
  landing: string | null;
  /** Forgets `landing`; called when the user leaves the guest-only pages. */
  clearLanding: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Owns the auth lifecycle (ADR-03, spec 5.1/5.3): on boot it exchanges the refresh cookie for an
 * access token (kept in memory only, see `lib/auth-session`), mirrors session changes (login,
 * refresh, logout in this or another tab) into React state, and resets caches on logout.
 * Must render inside the router (it navigates) and under Query/I18n/Toast providers.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { adoptLocale, setLocalePersister } = useI18n();
  const session = useSyncExternalStore(subscribeSession, getSession);
  // `loading` until the boot refresh settles; a session that appears earlier also ends it.
  const [booted, setBooted] = useState(() => getSession() !== null);
  const [loggedOutByUser, setLoggedOutByUser] = useState(false);
  const [landing, setLanding] = useState<string | null>(null);
  const clearLanding = useCallback(() => setLanding(null), []);
  const localeRequestRef = useRef(0);

  const user = session?.user ?? null;
  const status: AuthStatus = session ? 'authenticated' : booted ? 'guest' : 'loading';

  useEffect(() => {
    const stopSync = startAuthSync();
    let lastUserId = getSession()?.user.id ?? null;
    const stopSession = subscribeSession((auth) => {
      if (auth) {
        setBooted(true);
        setLoggedOutByUser(false);
        if (lastUserId !== null && lastUserId !== auth.user.id) {
          queryClient.clear(); // another account took over this browser: drop its data
          setLanding(null);
        }
        lastUserId = auth.user.id;
        queryClient.setQueryData(queryKeys.me(), auth.user);
      } else {
        lastUserId = null;
        setLanding(null);
        queryClient.clear();
        clearMutations();
      }
    });
    const stopEnd = subscribeSessionEnd((reason) => {
      if (reason === 'REFRESH_TOKEN_INVALID') {
        toast.info('auth.sessionExpired');
      } else if (reason === 'REFRESH_TOKEN_REUSED') {
        toast.error('auth.sessionRevoked');
      }
      // The route guard redirects to /login?next=<current path>.
    });

    if (!getSession()) {
      // Boot (US-AUTH-03 AC2): concurrent callers (StrictMode, /auth/callback) share one request.
      refreshSession()
        .catch(() => undefined) // no/invalid cookie or API down: continue as a guest
        .finally(() => setBooted(true));
    }
    return () => {
      stopSync();
      stopSession();
      stopEnd();
    };
  }, [queryClient, toast]);

  // The account's locale wins over the guest choice once we know the user (US-I18N-01 AC3).
  const accountLocale = user?.locale;
  useEffect(() => {
    if (accountLocale) {
      adoptLocale(accountLocale);
    }
  }, [accountLocale, adoptLocale]);

  const authenticated = status === 'authenticated';
  useEffect(() => {
    if (!authenticated) {
      setLocalePersister(null);
      return;
    }
    setLocalePersister((locale) => {
      const request = ++localeRequestRef.current;
      api
        .patch<UserDto>('/users/me', { locale })
        .then((user) => {
          if (request === localeRequestRef.current) {
            patchSessionUser(user);
          }
        })
        .catch(() => toast.error('auth.localeSaveFailed'));
    });
    return () => setLocalePersister(null);
  }, [authenticated, setLocalePersister, toast]);

  const authenticate = useCallback(async (path: string, body?: unknown): Promise<UserDto> => {
    const auth = await api.post<AuthResponse>(path, body, { auth: false });
    commitSession(auth);
    return auth.user;
  }, []);

  const login = useCallback(
    (input: LoginInput) => authenticate('/auth/login', input),
    [authenticate],
  );
  const register = useCallback(
    (input: RegisterInput) => authenticate('/auth/register', input),
    [authenticate],
  );
  const demoLogin = useCallback(
    async (next?: string | null): Promise<UserDto> => {
      const auth = await api.post<AuthResponse>('/auth/demo-login', undefined, { auth: false });
      // Land on the demo workspace (US-DEMO-01 AC1) unless the visitor came for a specific page.
      // The workspaces are read with the fresh token before the session is committed. The guard must
      // know the target too: its own redirect would cancel ours while the lazy page is loading.
      let target = safeNextPath(next);
      if (!target) {
        try {
          const workspaces = await api.get<WorkspaceDto[]>('/workspaces', {
            auth: false,
            headers: { Authorization: `Bearer ${auth.accessToken}` },
          });
          // The oldest one is the seeded "TaskFlow Demo", even after the demo user created more.
          const oldest = [...workspaces].sort((a, b) =>
            a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0,
          )[0];
          target = oldest ? `/w/${oldest.id}` : null;
        } catch {
          target = null; // the list page at /w will load and report the problem itself
        }
      }
      flushSync(() => setLanding(target));
      commitSession(auth);
      if (target) {
        void navigate(target, { replace: true });
      }
      return auth.user;
    },
    [navigate],
  );

  const logout = useCallback(
    async (next?: string | null) => {
      setLoggedOutByUser(true);
      // Let a refresh that is already in flight finish first, so the server call below revokes the
      // newest rotated token, then drop the session locally (this also bumps the session epoch, which
      // makes any later-arriving refresh response a no-op instead of resurrecting the session).
      await Promise.race([waitForPendingRefresh(), wait(PENDING_REFRESH_WAIT_MS)]);
      clearSession(); // -> caches cleared, socket disconnected by SocketProvider
      void navigate(loginPath(next), { replace: true });
      try {
        await api.post('/auth/logout', undefined, { auth: false, keepalive: true });
      } catch {
        // The server call is best effort: the local session is already gone (logout is idempotent).
      }
    },
    [navigate],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      login,
      register,
      demoLogin,
      logout,
      loggedOutByUser,
      landing,
      clearLanding,
    }),
    [status, user, login, register, demoLogin, logout, loggedOutByUser, landing, clearLanding],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return context;
}

/** The signed-in user; only call below `RequireAuth` (throws for guests). */
export function useCurrentUser(): UserDto {
  const { user } = useAuth();
  if (!user) {
    throw new Error('useCurrentUser requires an authenticated user (render under <RequireAuth>)');
  }
  return user;
}
