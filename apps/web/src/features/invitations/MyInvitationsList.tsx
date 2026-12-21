import type { MyInvitationDto } from '@taskflow/shared';
import { useNavigate } from 'react-router';
import { Button } from '../../components/ui/Button';
import { useToast } from '../../components/ui/Toaster';
import { useFormat, useT } from '../../i18n/I18nProvider';
import { RoleLabel } from '../workspaces/RoleLabel';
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
    <li className="flex flex-col gap-4 rounded-xl bg-brand-soft p-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-[15px] text-ink">
          {invitation.invitedBy
            ? t('invitation.mine.invitedBy', { name: invitation.invitedBy.name })
            : t('invitation.mine.invitedByUnknown')}
        </p>
        <p className="text-lg font-semibold break-words text-ink">{workspaceName}</p>
        <p className="mt-1 flex flex-wrap gap-x-4 text-sm text-muted">
          <RoleLabel role={invitation.role} />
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
    <ul className="flex max-w-3xl flex-col gap-3">
      {invitations.map((invitation) => (
        <InvitationRow key={invitation.id} invitation={invitation} />
      ))}
    </ul>
  );
}
