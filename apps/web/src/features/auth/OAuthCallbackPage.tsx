import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Spinner } from '../../components/ui/Spinner';
import { useT } from '../../i18n/I18nProvider';
import { DEFAULT_AFTER_LOGIN_PATH } from '../../lib/navigation';
import { takeNextPath } from '../../lib/oauth-next';
import { AuthLayout } from './AuthLayout';
import { useAuth } from './AuthProvider';

/**
 * `/auth/callback` (spec 5.2). The API already set the `tf_refresh` cookie before redirecting here;
 * `AuthProvider`'s boot refresh turns it into an access token, so this page only waits for it.
 * It never reads a token from the URL: only `?error=` and `?notice=PASSWORD_DISABLED`.
 */
export function OAuthCallbackPage() {
  const t = useT();
  const { status } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const error = params.get('error');
  // The notice is one-time: remember it in state, then strip it from the URL.
  const [passwordDisabled] = useState(() => params.get('notice') === 'PASSWORD_DISABLED');
  const redirected = useRef(false);

  useEffect(() => {
    if (params.has('notice')) {
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  const leave = useCallback(() => {
    if (!redirected.current) {
      redirected.current = true;
      void navigate(takeNextPath() ?? DEFAULT_AFTER_LOGIN_PATH, { replace: true });
    }
  }, [navigate]);

  useEffect(() => {
    if (status === 'authenticated' && !error && !passwordDisabled) {
      leave();
    }
  }, [status, error, passwordDisabled, leave]);

  // Leaving through an error path: forget the parked `next` so it cannot leak into a later sign-in.
  const failed = Boolean(error) || status === 'guest';
  useEffect(() => {
    if (failed) {
      takeNextPath();
    }
  }, [failed]);

  if (error) {
    return <Navigate to={`/login?error=${encodeURIComponent(error)}`} replace />;
  }
  if (status === 'guest') {
    return <Navigate to="/login?error=OAUTH_FAILED" replace />;
  }
  if (status === 'authenticated' && passwordDisabled) {
    return (
      <AuthLayout title={t('auth.callback.noticeTitle')}>
        <Alert tone="info">{t('auth.callback.passwordDisabled')}</Alert>
        <Button fullWidth onClick={leave}>
          {t('common.continue')}
        </Button>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout title={t('auth.callback.title')}>
      <div className="flex justify-center py-4">
        <Spinner size="lg" />
      </div>
    </AuthLayout>
  );
}
