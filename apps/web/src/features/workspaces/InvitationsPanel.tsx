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
import { ErrorState } from '../../components/ui/QueryStates';
import { Select } from '../../components/ui/Select';
import { Spinner } from '../../components/ui/Spinner';
import { useToast } from '../../components/ui/Toaster';
import { useFormat, useT } from '../../i18n/I18nProvider';
import { applyApiErrorOrToast, zodFormResolver } from '../../lib/form';
import { useCreateInvitation, useRevokeInvitation, useWorkspaceInvitations } from './queries';
import { RoleBadge, ROLE_LABEL_KEYS } from './RoleBadge';

const FIELDS = ['email', 'role'] as const;

/** Pending invitations of the workspace + "invite" dialog (US-WS-04). OWNER/ADMIN only. */
export function InvitationsPanel({ workspace }: { workspace: WorkspaceDto }) {
  const t = useT();
  const format = useFormat();
  const toast = useToast();
  const invitations = useWorkspaceInvitations(workspace.id, true);
  const revoke = useRevokeInvitation(workspace.id);
  const [inviting, setInviting] = useState(false);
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
    content = (
      <div className="flex justify-center py-6">
        <Spinner />
      </div>
    );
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
      <div className="rounded-md border border-dashed border-slate-300 p-6 text-center">
        <p className="font-medium text-slate-900">{t('invitation.panel.empty.title')}</p>
        <p className="text-sm text-slate-700">{t('invitation.panel.empty.description')}</p>
      </div>
    );
  } else {
    content = (
      <ul className="divide-y divide-slate-200">
        {invitations.data.map((invitation) => (
          <li
            key={invitation.id}
            className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0"
          >
            <div className="min-w-0 flex-1 basis-48">
              <p className="break-all text-sm font-medium text-slate-900">{invitation.email}</p>
              <p className="text-xs text-slate-600">
                {t('invitation.expiresOn', { date: format.date(invitation.expiresAt) })}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <RoleBadge role={invitation.role} />
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setRevoking(invitation)}
                aria-label={t('invitation.panel.revokeLabel', { email: invitation.email })}
              >
                {t('invitation.panel.revoke')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section
      aria-labelledby="invitations-heading"
      className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="invitations-heading" className="text-lg font-semibold text-slate-900">
          {t('invitation.panel.title')}
        </h2>
        {can(workspace.myRole, 'invitation:create_member') ? (
          <Button size="sm" onClick={() => setInviting(true)}>
            <PlusIcon />
            {t('invitation.panel.invite')}
          </Button>
        ) : null}
      </div>
      {content}
      {inviting ? <InviteDialog workspace={workspace} onClose={() => setInviting(false)} /> : null}
      <ConfirmDialog
        open={revoking !== null}
        onClose={() => setRevoking(null)}
        onConfirm={confirmRevoke}
        title={t('invitation.panel.revokeConfirmTitle')}
        message={t('invitation.panel.revokeConfirmMessage', { email: revoking?.email ?? '' })}
        confirmLabel={t('invitation.panel.revoke')}
      />
    </section>
  );
}

function InviteDialog({ workspace, onClose }: { workspace: WorkspaceDto; onClose: () => void }) {
  const t = useT();
  const toast = useToast();
  const formId = useId();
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

  if (created) {
    return (
      <Modal
        open
        onClose={onClose}
        title={t('invitation.invite.resultTitle')}
        description={t('invitation.invite.resultDescription', { email: created.invitation.email })}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                reset();
                setCreated(null);
              }}
            >
              {t('invitation.invite.another')}
            </Button>
            <Button onClick={onClose}>{t('common.close')}</Button>
          </>
        }
      >
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <Input
              label={t('invitation.invite.link')}
              value={created.inviteUrl}
              readOnly
              onFocus={(event) => event.currentTarget.select()}
            />
          </div>
          <Button variant="secondary" onClick={() => void copy(created.inviteUrl)}>
            {t('invitation.invite.copy')}
          </Button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t('invitation.invite.title')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={isSubmitting}>
            {t('invitation.invite.submit')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => void onSubmit(event)}
        noValidate
        className="flex flex-col gap-4"
      >
        <Input
          label={t('invitation.invite.email')}
          type="email"
          inputMode="email"
          autoComplete="off"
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
    </Modal>
  );
}
