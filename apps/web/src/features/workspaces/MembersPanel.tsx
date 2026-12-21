import { can, type InvitableRole, type MemberDto, type WorkspaceDto } from '@taskflow/shared';
import { useState } from 'react';
import { Avatar } from '../../components/ui/Avatar';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Dropdown, type DropdownItem } from '../../components/ui/Dropdown';
import { MoreIcon } from '../../components/ui/icons';
import { SettingsSection } from '../../components/ui/Page';
import { ErrorState } from '../../components/ui/QueryStates';
import { Select } from '../../components/ui/Select';
import { RowsSkeleton } from '../../components/ui/Skeleton';
import { useToast } from '../../components/ui/Toaster';
import { useFormat, useT } from '../../i18n/I18nProvider';
import { useCurrentUser } from '../auth/AuthProvider';
import {
  useChangeMemberRole,
  useRemoveMember,
  useTransferOwnership,
  useWorkspaceMembers,
} from './queries';
import { RoleLabel, ROLE_LABEL_KEYS } from './RoleLabel';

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
    content = <RowsSkeleton />;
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
      <ul className="flex flex-col gap-5">
        {members.data.map((member) => {
          const isMe = member.user.id === me.id;
          const roleEditable =
            can(myRole, 'member:change_role') && member.role !== 'OWNER' && !isMe;
          const actions: DropdownItem[] = [];
          if (can(myRole, 'workspace:transfer') && !isMe) {
            actions.push({
              key: 'transfer',
              label: t('member.transfer'),
              onSelect: () => setTransferring(member),
            });
          }
          if (canRemove(member)) {
            actions.push({
              key: 'remove',
              label: t('member.removeConfirm'),
              tone: 'danger',
              onSelect: () => setRemoving(member),
            });
          }
          return (
            <li key={member.user.id} className="flex items-start gap-3 sm:items-center">
              <Avatar name={member.user.name} src={member.user.avatarUrl} />
              <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold break-words text-ink">
                    {member.user.name}
                    {isMe ? (
                      <span className="font-normal text-muted"> {t('member.you')}</span>
                    ) : null}
                  </p>
                  <p
                    className="text-sm break-all text-muted"
                    title={t('member.joinedAt', { date: format.date(member.joinedAt) })}
                  >
                    {member.user.email}
                  </p>
                </div>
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
                  <span className="text-[15px] text-ink">
                    <RoleLabel role={member.role} />
                  </span>
                )}
              </div>
              {can(myRole, 'member:remove_member') ? (
                <div className="flex size-10 shrink-0 items-center justify-center">
                  {actions.length > 0 ? (
                    <Dropdown
                      label={t('member.actions', { name: member.user.name })}
                      showChevron={false}
                      trigger={
                        <span className="inline-flex size-8 items-center justify-center">
                          <MoreIcon width={20} height={20} />
                        </span>
                      }
                      items={actions}
                    />
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <SettingsSection id="members-heading" title={t('member.title')} description={t('member.hint')}>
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
    </SettingsSection>
  );
}
