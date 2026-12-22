import { useState } from 'react';
import { useLocation, useNavigate, useParams, Link } from 'react-router';
import { Alert } from '../../components/ui/Alert';
import { Button, buttonClass } from '../../components/ui/Button';
import { InvitationIllustration } from '../../components/ui/illustrations';
import { PageTitle } from '../../components/ui/Page';
import { ErrorState, isMissingResource, NotFoundState } from '../../components/ui/QueryStates';
import { FullPageSpinner } from '../../components/ui/Spinner';
import { useToast } from '../../components/ui/Toaster';
import { useFormat, useT } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/messages';
import { cn } from '../../lib/cn';
import { useDocumentTitle } from '../../lib/use-document-title';
import { useAuth } from '../auth/AuthProvider';
import { RoleLabel } from '../workspaces/RoleLabel';
import { useAcceptInvitation, useDeclineInvitation, useInvitationPreview } from './queries';

const UNAVAILABLE_KEYS = {
  ACCEPTED: 'invitation.page.unavailable.ACCEPTED',
  DECLINED: 'invitation.page.unavailable.DECLINED',
  REVOKED: 'invitation.page.unavailable.REVOKED',
  EXPIRED: 'invitation.page.unavailable.EXPIRED',
} as const satisfies Record<string, MessageKey>;

/**
 * `/invite/:token` (US-WS-05). The guard already sent guests to `/login?next=...`. The preview shows
 * the workspace, who invited me and the masked address; accepting needs a matching account email.
 */
export function InviteAcceptPage() {
  const t = useT();
  const format = useFormat();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const { logout } = useAuth();
  const { token = '' } = useParams();
  const query = useInvitationPreview(token);
  const accept = useAcceptInvitation();
  const decline = useDeclineInvitation();
  useDocumentTitle(t('invitation.page.title'));
  const [now] = useState(() => Date.now());

  if (query.isPending) {
    return <FullPageSpinner />;
  }
  if (query.isError) {
    if (isMissingResource(query.error)) {
      return (
        <NotFoundState
          action={
            <Link
              to="/w"
              className="font-semibold text-brand-ink underline-offset-2 hover:underline"
            >
              {t('workspace.nav.allWorkspaces')}
            </Link>
          }
        />
      );
    }
    return (
      <ErrorState
        error={query.error}
        onRetry={() => void query.refetch()}
        title={t('invitation.page.loadFailed')}
      />
    );
  }

  const invitation = query.data;
  const expired =
    invitation.status === 'EXPIRED' || new Date(invitation.expiresAt).getTime() <= now;
  const unavailableKey =
    invitation.status === 'PENDING' && !expired
      ? null
      : UNAVAILABLE_KEYS[invitation.status === 'PENDING' ? 'EXPIRED' : invitation.status];
  const busy = accept.isPending || decline.isPending;

  const onAccept = () =>
    accept.mutate(invitation.id, {
      onSuccess: (workspace) => {
        toast.success('invitation.accepted', { name: workspace.name });
        void navigate(`/w/${workspace.id}`, { replace: true });
      },
      onError: (error) => toast.apiError(error),
    });
  const onDecline = () =>
    decline.mutate(invitation.id, {
      onSuccess: () => {
        toast.success('invitation.declined');
        void navigate('/w', { replace: true });
      },
      onError: (error) => toast.apiError(error),
    });
  const onSwitchAccount = () => {
    void logout(`${location.pathname}${location.search}`);
  };

  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-6 px-4 pt-10 pb-16 sm:pt-16">
      <div className="-ml-[54px]">
        <InvitationIllustration />
      </div>
      <div>
        <p className="text-base text-muted">
          {invitation.invitedBy
            ? t('invitation.mine.invitedBy', { name: invitation.invitedBy.name })
            : t('invitation.mine.invitedByUnknown')}
        </p>
        <PageTitle>{invitation.workspace.name}</PageTitle>
      </div>
      <dl className="grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-2 text-[15px]">
        <dt className="text-muted">{t('invitation.page.role')}</dt>
        <dd className="font-semibold text-ink">
          <RoleLabel role={invitation.role} />
        </dd>
        <dt className="text-muted">{t('invitation.page.sentTo')}</dt>
        <dd className="font-semibold break-all text-ink">{invitation.emailMasked}</dd>
        <dt className="text-muted">{t('invitation.page.expires')}</dt>
        <dd className="font-semibold text-ink">{format.dateTime(invitation.expiresAt)}</dd>
      </dl>

      {unavailableKey ? (
        <Alert tone="error">{t(unavailableKey)}</Alert>
      ) : !invitation.emailMatches ? (
        <Alert tone="error" title={t('invitation.page.mismatchTitle')}>
          {t('invitation.page.mismatch', { email: invitation.emailMasked })}
        </Alert>
      ) : null}

      {unavailableKey ? (
        <Link to="/w" className={cn(buttonClass(), 'w-fit')}>
          {t('common.backHome')}
        </Link>
      ) : invitation.emailMatches ? (
        <div className="flex flex-wrap gap-2">
          <Button onClick={onAccept} loading={accept.isPending} disabled={busy}>
            {t('invitation.accept')}
          </Button>
          <Button
            variant="secondary"
            onClick={onDecline}
            loading={decline.isPending}
            disabled={busy}
          >
            {t('invitation.decline')}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button onClick={onSwitchAccount}>{t('invitation.page.switchAccount')}</Button>
          <Button variant="ghost" onClick={() => void navigate('/w')}>
            {t('common.backHome')}
          </Button>
        </div>
      )}
    </div>
  );
}
