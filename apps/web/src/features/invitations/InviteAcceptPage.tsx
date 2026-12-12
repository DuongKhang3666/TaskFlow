import { useState } from 'react';
import { useLocation, useNavigate, useParams, Link } from 'react-router';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { ErrorState, isMissingResource, NotFoundState } from '../../components/ui/QueryStates';
import { FullPageSpinner } from '../../components/ui/Spinner';
import { useToast } from '../../components/ui/Toaster';
import { useFormat, useT } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/messages';
import { useAuth } from '../auth/AuthProvider';
import { RoleBadge } from '../workspaces/RoleBadge';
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
  const [now] = useState(() => Date.now());

  if (query.isPending) {
    return <FullPageSpinner />;
  }
  if (query.isError) {
    if (isMissingResource(query.error)) {
      return (
        <NotFoundState
          action={
            <Link to="/w" className="text-sm font-medium text-blue-700 hover:underline">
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
    <div className="mx-auto flex w-full max-w-md flex-col gap-5 px-4 py-10">
      <div className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900">{t('invitation.page.title')}</h1>
        <p className="text-slate-800">
          {invitation.invitedBy
            ? t('invitation.page.invitedBy', {
                name: invitation.invitedBy.name,
                workspace: invitation.workspace.name,
              })
            : t('invitation.page.invitedByUnknown', { workspace: invitation.workspace.name })}
        </p>
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-sm">
          <dt className="text-slate-600">{t('invitation.page.role')}</dt>
          <dd>
            <RoleBadge role={invitation.role} />
          </dd>
          <dt className="text-slate-600">{t('invitation.page.sentTo')}</dt>
          <dd className="break-all font-medium text-slate-900">{invitation.emailMasked}</dd>
          <dt className="text-slate-600">{t('invitation.page.expires')}</dt>
          <dd className="text-slate-900">{format.dateTime(invitation.expiresAt)}</dd>
        </dl>

        {unavailableKey ? (
          <Alert tone="error">{t(unavailableKey)}</Alert>
        ) : !invitation.emailMatches ? (
          <Alert tone="error" title={t('invitation.page.mismatchTitle')}>
            {t('invitation.page.mismatch', { email: invitation.emailMasked })}
          </Alert>
        ) : null}

        {unavailableKey ? (
          <Link
            to="/w"
            className="w-fit rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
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
    </div>
  );
}
