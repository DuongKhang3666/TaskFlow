import type { MyInvitationDto } from '@taskflow/shared';
import { useNavigate } from 'react-router';
import { Button } from '../../components/ui/Button';
import { useToast } from '../../components/ui/Toaster';
import { useFormat, useT } from '../../i18n/I18nProvider';
import { RoleBadge } from '../workspaces/RoleBadge';
import { useAcceptInvitation, useDeclineInvitation } from './queries';

function InvitationRow({ invitation }: { invitation: MyInvitationDto }) {
  const t = useT();
  const format = useFormat();
  const toast = useToast();
  const navigate = useNavigate();
  const accept = useAcceptInvitation();
  const decline = useDeclineInvitation();
  const busy = accept.isPending || decline.isPending;
  const workspaceName = invitation.workspace.name;

  const onAccept = () =>
    accept.mutate(invitation.id, {
      onSuccess: (workspace) => {
        toast.success('invitation.accepted', { name: workspace.name });
        void navigate(`/w/${workspace.id}`);
      },
      onError: (error) => toast.apiError(error),
    });
  const onDecline = () =>
    decline.mutate(invitation.id, {
      onSuccess: () => toast.success('invitation.declined'),
      onError: (error) => toast.apiError(error),
    });

  return (
    <li className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="break-words font-semibold text-slate-900">{workspaceName}</p>
        <p className="text-sm text-slate-700">
          {invitation.invitedBy
            ? t('invitation.mine.invitedBy', { name: invitation.invitedBy.name })
            : t('invitation.mine.invitedByUnknown')}
        </p>
        <p className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
          <RoleBadge role={invitation.role} />
          <span>{t('invitation.expiresOn', { date: format.date(invitation.expiresAt) })}</span>
        </p>
      </div>
      <div className="flex shrink-0 gap-2">
        <Button
          variant="secondary"
          onClick={onDecline}
          loading={decline.isPending}
          disabled={busy}
          aria-label={t('invitation.mine.declineLabel', { name: workspaceName })}
        >
          {t('invitation.decline')}
        </Button>
        <Button
          onClick={onAccept}
          loading={accept.isPending}
          disabled={busy}
          aria-label={t('invitation.mine.acceptLabel', { name: workspaceName })}
        >
          {t('invitation.accept')}
        </Button>
      </div>
    </li>
  );
}

/** Pending invitations addressed to the signed-in user (accept / decline in place, US-WS-05). */
export function MyInvitationsList({ invitations }: { invitations: readonly MyInvitationDto[] }) {
  return (
    <ul className="flex flex-col gap-3">
      {invitations.map((invitation) => (
        <InvitationRow key={invitation.id} invitation={invitation} />
      ))}
    </ul>
  );
}
