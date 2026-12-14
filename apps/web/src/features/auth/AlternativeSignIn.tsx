import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { apiErrorMessage, type TranslatableMessage } from '../../i18n/error-messages';
import { useT } from '../../i18n/I18nProvider';
import { useAppConfig } from '../../lib/app-config';
import { env } from '../../lib/env';
import { rememberNextPath } from '../../lib/oauth-next';
import { useAuth } from './AuthProvider';

/** Browser-level navigation to the API: Google redirects back to `/auth/callback` (spec 5.2). */
function startGoogleLogin(next: string | null): void {
  rememberNextPath(next);
  window.location.assign(`${env.VITE_API_BASE_URL}/auth/google`);
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" width={18} height={18} aria-hidden="true" focusable="false">
      <path
        fill="#4285F4"
        d="M22.5 12.27c0-.8-.07-1.56-.2-2.3H12v4.35h5.9a5.05 5.05 0 0 1-2.19 3.31v2.75h3.54c2.07-1.9 3.25-4.72 3.25-8.11Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.67l-3.54-2.75c-.98.66-2.23 1.06-3.74 1.06-2.87 0-5.3-1.94-6.17-4.55H2.17v2.84A11 11 0 0 0 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M5.83 14.09a6.6 6.6 0 0 1 0-4.18V7.07H2.17a11 11 0 0 0 0 9.86l3.66-2.84Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.17 7.07l3.66 2.84C6.7 7.32 9.13 5.38 12 5.38Z"
      />
    </svg>
  );
}

/**
 * "Continue with Google" and "Try the demo account", each shown only when `GET /config` enables it
 * (US-AUTH-05 AC6, US-DEMO-01 AC4). Renders nothing when neither is available.
 */
export function AlternativeSignIn({
  next,
  onError,
}: {
  /** Path to return to after signing in (already validated). */
  next: string | null;
  onError: (message: TranslatableMessage | null) => void;
}) {
  const t = useT();
  const { config } = useAppConfig();
  const { demoLogin } = useAuth();
  const [demoPending, setDemoPending] = useState(false);

  if (!config?.googleOAuthEnabled && !config?.demoMode) {
    return null;
  }

  const handleDemo = async () => {
    onError(null);
    setDemoPending(true);
    try {
      await demoLogin(next);
    } catch (error) {
      onError(apiErrorMessage(error));
      setDemoPending(false);
    }
  };

  return (
    <>
      <div className="flex items-center gap-3 text-xs uppercase text-slate-600" role="separator">
        <span className="h-px flex-1 bg-slate-200" />
        <span>{t('common.or')}</span>
        <span className="h-px flex-1 bg-slate-200" />
      </div>
      <div className="flex flex-col gap-2">
        {config.googleOAuthEnabled ? (
          <Button variant="secondary" fullWidth onClick={() => startGoogleLogin(next)}>
            <GoogleMark />
            {t('auth.google')}
          </Button>
        ) : null}
        {config.demoMode ? (
          <Button
            variant="secondary"
            fullWidth
            loading={demoPending}
            onClick={() => void handleDemo()}
          >
            {t('auth.demoLogin')}
          </Button>
        ) : null}
      </div>
    </>
  );
}
