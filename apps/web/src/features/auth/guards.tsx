import { useEffect } from 'react';
import { Navigate, Outlet, useLocation, useSearchParams } from 'react-router';
import { FullPageSpinner } from '../../components/ui/Spinner';
import { DEFAULT_AFTER_LOGIN_PATH, loginPath, safeNextPath } from '../../lib/navigation';
import { useAuth } from './AuthProvider';

/**
 * Protected routes: waits for the boot refresh, then lets authenticated users through and sends
 * guests to `/login?next=<current path>` so they come back after signing in.
 */
export function RequireAuth() {
  const { status, loggedOutByUser } = useAuth();
  const location = useLocation();
  if (status === 'loading') {
    return <FullPageSpinner />;
  }
  if (status === 'guest') {
    const next = loggedOutByUser ? null : `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to={loginPath(next)} replace />;
  }
  return <Outlet />;
}

/** `/login` and `/register`: signed-in users go to `?next=` (when safe) or `/w`. */
export function GuestOnly() {
  const { status, landing, clearLanding } = useAuth();
  const [params] = useSearchParams();
  // The demo landing is for this one sign-in: a later visit to /login?next= must follow `next`.
  useEffect(() => clearLanding, [clearLanding]);
  if (status === 'loading') {
    return <FullPageSpinner />;
  }
  if (status === 'authenticated') {
    return (
      <Navigate
        to={landing ?? safeNextPath(params.get('next')) ?? DEFAULT_AFTER_LOGIN_PATH}
        replace
      />
    );
  }
  return <Outlet />;
}
