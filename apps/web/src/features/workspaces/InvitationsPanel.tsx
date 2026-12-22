import {
  can,
  type CreateInvitationInput,
  type CreateInvitationResponse,
  createInvitationSchema,
  INVITABLE_ROLES,
  type InvitationDto,
  LIMITS,
  type WorkspaceDto,
} from '@taskflow/shared';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PlusIcon } from '../../components/ui/icons';
import { SettingsSection } from '../../components/ui/Page';
import { ErrorState } from '../../components/ui/QueryStates';
import { Select } from '../../components/ui/Select';
import { RowsSkeleton } from '../../components/ui/Skeleton';
import { useToast } from '../../components/ui/Toaster';
import { useFormat, useT } from '../../i18n/I18nProvider';
import { useAppConfig } from '../../lib/app-config';
import { applyApiErrorOrToast, zodFormResolver } from '../../lib/form';
import { usePresence } from '../../lib/use-presence';
import { useCreateInvitation, useRevokeInvitation, useWorkspaceInvitations } from './queries';
import { RoleLabel, ROLE_LABEL_KEYS } from './RoleLabel';

const FIELDS = ['email', 'role'] as const;

/** Pending invitations of the workspace + "invite" dialog (US-WS-04). OWNER/ADMIN only. */
export function InvitationsPanel({ workspace }: { workspace: WorkspaceDto }) {
  const t = useT();
  const format = useFormat();
  const toast = useToast();
  const invitations = useWorkspaceInvitations(workspace.id);
  const revoke = useRevokeInvitation(workspace.id);
  const [inviting, setInviting] = useState(false);
  const inviteDialog = usePresence(inviting);
  const [revoking, setRevoking] = useState<InvitationDto | null>(null);

  const confirmRevoke = async () => {
    if (!revoking) {
      return;
    }
    try {
      await revoke.mutateAsync(revoking.id);
    } catch (error) {
      toast.apiError(error);
      setRevoking(null);
      return;
    }
    toast.success('invitation.revoked');
    setRevoking(null);
  };

  let content;
  if (invitations.isPending) {
    content = <RowsSkeleton />;
  } else if (invitations.isError) {
    content = (
      <ErrorState
        error={invitations.error}
        onRetry={() => void invitations.refetch()}
        title={t('invitation.panel.loadFailed')}
      />
    );
  } else if (invitations.data.length === 0) {
    content = (
      <div>
        <p className="text-[15px] font-semibold text-ink">{t('invitation.panel.empty.title')}</p>
        <p className="mt-0.5 text-[15px] text-muted">{t('invitation.panel.empty.description')}</p>
      </div>
    );
  } else {
    content = (
      <ul className="flex flex-col gap-5">
        {invitations.data.map((invitation) => (
          <li key={invitation.id} className="flex items-center gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold break-all text-ink">{invitation.email}</p>
              <p className="flex flex-wrap gap-x-4 text-sm text-muted">
                <RoleLabel role={invitation.role} />
                <span>
                  {t('invitation.expiresOn', { date: format.date(invitation.expiresAt) })}
                </span>
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setRevoking(invitation)}
              aria-label={t('invitation.panel.revokeLabel', { email: invitation.email })}
            >
              {t('invitation.panel.revoke')}
            </Button>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <SettingsSection
      id="invitations-heading"
      title={t('invitation.panel.title')}
      description={t('invitation.panel.hint')}
    >
      <div className="flex flex-col items-start gap-6">
        <div className="w-full">{content}</div>
        {can(workspace.myRole, 'invitation:create_member') ? (
          <Button onClick={() => setInviting(true)}>
            <PlusIcon />
            {t('invitation.panel.invite')}
          </Button>
        ) : null}
      </div>
      {inviteDialog.mounted ? (
        <InviteDialog open={inviting} workspace={workspace} onClose={() => setInviting(false)} />
      ) : null}
      <ConfirmDialog
        open={revoking !== null}
        onClose={() => setRevoking(null)}
        onConfirm={confirmRevoke}
        title={t('invitation.panel.revokeConfirmTitle')}
        message={t('invitation.panel.revokeConfirmMessage', { email: revoking?.email ?? '' })}
        confirmLabel={t('invitation.panel.revoke')}
      />
    </SettingsSection>
  );
}

function InviteDialog({
  open,
  workspace,
  onClose,
}: {
  open: boolean;
  workspace: WorkspaceDto;
  onClose: () => void;
}) {
  const t = useT();
  const toast = useToast();
  const formId = useId();
  const { config } = useAppConfig();
  const create = useCreateInvitation(workspace.id);
  const [created, setCreated] = useState<CreateInvitationResponse | null>(null);
  const roles = INVITABLE_ROLES.filter(
    (role) => role === 'MEMBER' || can(workspace.myRole, 'invitation:create_admin'),
  );
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof createInvitationSchema>, unknown, CreateInvitationInput>({
    resolver: zodFormResolver(createInvitationSchema),
    defaultValues: { email: '', role: 'MEMBER' },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      setCreated(await create.mutateAsync(values));
    } catch (error) {
      applyApiErrorOrToast(
        error,
        setError,
        {
          fields: FIELDS,
          fieldByCode: { ALREADY_MEMBER: 'email', INVITATION_PENDING_EXISTS: 'email' },
        },
        toast,
      );
    }
  });

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success('invitation.invite.copied');
    } catch {
      toast.error('invitation.invite.copyFailed');
    }
  };

  // One dialog with two steps, so the result replaces the form in place.
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={created ? t('invitation.invite.resultTitle') : t('invitation.invite.title')}
      description={
        created
          ? t(
              config?.mailEnabled
                ? 'invitation.invite.resultDescriptionEmailed'
                : 'invitation.invite.resultDescription',
              { email: created.invitation.email },
            )
          : undefined
      }
      footer={
        created ? (
          <>
            <Button
              key="another"
              variant="secondary"
              onClick={() => {
                reset();
                setCreated(null);
              }}
            >
              {t('invitation.invite.another')}
            </Button>
            <Button key="done" onClick={onClose}>
              {t('common.close')}
            </Button>
          </>
        ) : (
          <>
            <Button key="cancel" variant="secondary" onClick={onClose} disabled={isSubmitting}>
              {t('common.cancel')}
            </Button>
            <Button key="submit" type="submit" form={formId} loading={isSubmitting}>
              {t('invitation.invite.submit')}
            </Button>
          </>
        )
      }
    >
      {created ? (
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <Input
              key="link"
              label={t('invitation.invite.link')}
              value={created.inviteUrl}
              readOnly
              autoFocus
              onFocus={(event) => event.currentTarget.select()}
            />
          </div>
          <Button variant="secondary" onClick={() => void copy(created.inviteUrl)}>
            {t('invitation.invite.copy')}
          </Button>
        </div>
      ) : (
        <form
          id={formId}
          onSubmit={(event) => void onSubmit(event)}
          noValidate
          className="flex flex-col gap-5"
        >
          <Input
            key="email"
            label={t('invitation.invite.email')}
            type="email"
            inputMode="email"
            autoComplete="off"
            autoFocus
            maxLength={LIMITS.email}
            error={errors.email}
            {...register('email')}
          />
          <Select label={t('invitation.invite.role')} error={errors.role} {...register('role')}>
            {roles.map((role) => (
              <option key={role} value={role}>
                {t(ROLE_LABEL_KEYS[role])}
              </option>
            ))}
          </Select>
        </form>
      )}
    </Modal>
  );
}
