import { can, type InvitableRole, type MemberDto, type WorkspaceDto } from '@taskflow/shared';
import { useState } from 'react';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ErrorState } from '../../components/ui/QueryStates';
import { Select } from '../../components/ui/Select';
import { Spinner } from '../../components/ui/Spinner';
import { useToast } from '../../components/ui/Toaster';
import { useFormat, useT } from '../../i18n/I18nProvider';
import { useCurrentUser } from '../auth/AuthProvider';
import {
  useChangeMemberRole,
  useRemoveMember,
  useTransferOwnership,
  useWorkspaceMembers,
} from './queries';
import { RoleBadge, ROLE_LABEL_KEYS } from './RoleBadge';

/** Members list with role change and removal, shown according to the permission matrix (3.2). */
export function MembersPanel({ workspace }: { workspace: WorkspaceDto }) {
  const t = useT();
  const format = useFormat();
  const toast = useToast();
  const me = useCurrentUser();
  const members = useWorkspaceMembers(workspace.id);
  const changeRole = useChangeMemberRole(workspace.id);
  const remove = useRemoveMember(workspace.id);
  const [changing, setChanging] = useState<{ member: MemberDto; role: InvitableRole } | null>(null);
  const transfer = useTransferOwnership(workspace.id, me.id);
  const [removing, setRemoving] = useState<MemberDto | null>(null);
  const [transferring, setTransferring] = useState<MemberDto | null>(null);
  const myRole = workspace.myRole;

  const canRemove = (member: MemberDto) => {
    if (member.user.id === me.id || member.role === 'OWNER') {
      return false; // leaving is in the danger zone; the owner can never be removed
    }
    return can(myRole, member.role === 'ADMIN' ? 'member:remove_admin' : 'member:remove_member');
  };

  /** Confirm-then-write: arrow keys on a closed select also fire `change`, so never write directly. */
  const confirmRoleChange = async () => {
    if (!changing) {
      return;
    }
    const { member, role } = changing;
    try {
      await changeRole.mutateAsync({ userId: member.user.id, role });
    } catch (error) {
      toast.apiError(error);
      setChanging(null);
      return;
    }
    toast.success('member.roleChanged', {
      name: member.user.name,
      role: t(ROLE_LABEL_KEYS[role]),
    });
    setChanging(null);
  };

  const confirmRemove = async () => {
    if (!removing) {
      return;
    }
    try {
      await remove.mutateAsync({ userId: removing.user.id, self: false });
    } catch (error) {
      toast.apiError(error);
      return;
    }
    toast.success('member.removed', { name: removing.user.name });
    setRemoving(null);
  };

  const confirmTransfer = async () => {
    if (!transferring) {
      return;
    }
    try {
      await transfer.mutateAsync(transferring.user.id);
    } catch (error) {
      toast.apiError(error);
      setTransferring(null);
      return;
    }
    toast.success('member.transferred', { name: transferring.user.name });
    setTransferring(null);
  };

  let content;
  if (members.isPending) {
    content = (
      <div className="flex justify-center py-6">
        <Spinner />
      </div>
    );
  } else if (members.isError) {
    content = (
      <ErrorState
        error={members.error}
        onRetry={() => void members.refetch()}
        title={t('member.loadFailed')}
      />
    );
  } else {
    content = (
      <ul className="divide-y divide-slate-200">
        {members.data.map((member) => {
          const isMe = member.user.id === me.id;
          const roleEditable =
            can(myRole, 'member:change_role') && member.role !== 'OWNER' && !isMe;
          return (
            <li
              key={member.user.id}
              className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0"
            >
              <Avatar name={member.user.name} src={member.user.avatarUrl} />
              <div className="min-w-0 flex-1 basis-48">
                <p className="break-words text-sm font-medium text-slate-900">
                  {member.user.name}
                  {isMe ? (
                    <span className="font-normal text-slate-600"> {t('member.you')}</span>
                  ) : null}
                </p>
                <p className="break-all text-xs text-slate-600">{member.user.email}</p>
                <p className="text-xs text-slate-600">
                  {t('member.joinedAt', { date: format.date(member.joinedAt) })}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {roleEditable ? (
                  <Select
                    dense
                    hideLabel
                    label={t('member.roleOf', { name: member.user.name })}
                    value={member.role}
                    aria-busy={changeRole.isPending || undefined}
                    onChange={(event) => {
                      const role = event.target.value === 'ADMIN' ? 'ADMIN' : 'MEMBER';
                      if (role !== member.role) {
                        setChanging({ member, role });
                      }
                    }}
                  >
                    <option value="ADMIN">{t(ROLE_LABEL_KEYS.ADMIN)}</option>
                    <option value="MEMBER">{t(ROLE_LABEL_KEYS.MEMBER)}</option>
                  </Select>
                ) : (
                  <RoleBadge role={member.role} />
                )}
                {can(myRole, 'workspace:transfer') && !isMe ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setTransferring(member)}
                    aria-label={t('member.transferLabel', { name: member.user.name })}
                  >
                    {t('member.transfer')}
                  </Button>
                ) : null}
                {canRemove(member) ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setRemoving(member)}
                    aria-label={t('member.removeLabel', { name: member.user.name })}
                  >
                    {t('member.remove')}
                  </Button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <section
      aria-labelledby="members-heading"
      className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
    >
      <h2 id="members-heading" className="text-lg font-semibold text-slate-900">
        {t('member.title')}
        {members.data ? (
          <span className="ml-2 text-sm font-normal text-slate-600">{members.data.length}</span>
        ) : null}
      </h2>
      {content}
      <ConfirmDialog
        open={changing !== null}
        onClose={() => setChanging(null)}
        onConfirm={confirmRoleChange}
        tone="primary"
        title={t('member.roleConfirmTitle', {
          name: changing?.member.user.name ?? '',
          role: changing ? t(ROLE_LABEL_KEYS[changing.role]) : '',
        })}
        message={t('member.roleConfirmMessage')}
        confirmLabel={t('member.roleConfirm')}
      />
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={confirmRemove}
        title={t('member.removeConfirmTitle', { name: removing?.user.name ?? '' })}
        message={t('member.removeConfirmMessage')}
        confirmLabel={t('member.removeConfirm')}
      />
      <ConfirmDialog
        open={transferring !== null}
        onClose={() => setTransferring(null)}
        onConfirm={confirmTransfer}
        title={t('member.transferConfirmTitle', { name: transferring?.user.name ?? '' })}
        message={t('member.transferConfirmMessage')}
        confirmLabel={t('member.transferConfirm')}
      />
    </section>
  );
}
