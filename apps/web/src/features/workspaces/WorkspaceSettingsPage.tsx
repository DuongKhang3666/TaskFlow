import {
  can,
  LIMITS,
  type UpdateWorkspaceInput,
  updateWorkspaceSchema,
  type WorkspaceDto,
} from '@taskflow/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import type { z } from 'zod';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Input, TextArea } from '../../components/ui/Input';
import { SettingsSection } from '../../components/ui/Page';
import { useToast } from '../../components/ui/Toaster';
import { useT } from '../../i18n/I18nProvider';
import { applyApiErrorOrToast, zodFormResolver } from '../../lib/form';
import { useCurrentUser } from '../auth/AuthProvider';
import { InvitationsPanel } from './InvitationsPanel';
import { MembersPanel } from './MembersPanel';
import {
  forgetWorkspace,
  useDeleteWorkspace,
  useRemoveMember,
  useUpdateWorkspace,
} from './queries';
import { WorkspaceShell } from './WorkspaceShell';

const FIELDS = ['name', 'description'] as const;

/** `/w/:workspaceId/settings`: info, members, invitations, leaving or deleting (US-WS-03..06). */
export function WorkspaceSettingsPage() {
  return (
    <WorkspaceShell>
      {(workspace) => (
        <div>
          <GeneralSection workspace={workspace} />
          <MembersPanel workspace={workspace} />
          {can(workspace.myRole, 'invitation:manage') ? (
            <InvitationsPanel workspace={workspace} />
          ) : null}
          <LeaveOrDeleteSection workspace={workspace} />
        </div>
      )}
    </WorkspaceShell>
  );
}

function GeneralSection({ workspace }: { workspace: WorkspaceDto }) {
  const t = useT();
  const toast = useToast();
  const update = useUpdateWorkspace(workspace.id);
  const editable = can(workspace.myRole, 'workspace:update');
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<z.input<typeof updateWorkspaceSchema>, unknown, UpdateWorkspaceInput>({
    resolver: zodFormResolver(updateWorkspaceSchema),
    defaultValues: { name: workspace.name, description: workspace.description ?? '' },
  });

  // Follow server-side changes (e.g. another admin renamed it) unless the user is mid-edit.
  useEffect(() => {
    if (!isDirty) {
      reset({ name: workspace.name, description: workspace.description ?? '' });
    }
  }, [isDirty, reset, workspace.name, workspace.description]);

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = await update.mutateAsync(values);
      reset({ name: saved.name, description: saved.description ?? '' });
      toast.success('workspace.settings.saved');
    } catch (error) {
      applyApiErrorOrToast(error, setError, { fields: FIELDS }, toast);
    }
  });

  return (
    <SettingsSection
      id="general-heading"
      title={t('workspace.settings.general')}
      description={t('workspace.settings.generalHint')}
    >
      {editable ? null : (
        <Alert tone="info" className="mb-5">
          {t('workspace.settings.readOnly')}
        </Alert>
      )}
      <form onSubmit={(event) => void onSubmit(event)} noValidate className="flex flex-col gap-5">
        <Input
          label={t('workspace.fields.name')}
          maxLength={LIMITS.workspaceName}
          autoComplete="off"
          disabled={!editable}
          error={errors.name}
          {...register('name')}
        />
        <TextArea
          label={t('workspace.fields.description')}
          maxLength={LIMITS.workspaceDescription}
          disabled={!editable}
          error={errors.description}
          {...register('description')}
        />
        {editable ? (
          <div>
            <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
              {t('common.save')}
            </Button>
          </div>
        ) : null}
      </form>
    </SettingsSection>
  );
}

function DangerAction({
  description,
  label,
  onClick,
}: {
  description: string;
  label: string;
  onClick: () => void;
}) {
  return (
    <div className="flex flex-col items-start gap-4">
      <p className="text-[15px] leading-relaxed text-ink">{description}</p>
      <Button variant="danger" onClick={onClick}>
        {label}
      </Button>
    </div>
  );
}

/** Leaving (admins, members) or deleting (owner) the workspace. */
function LeaveOrDeleteSection({ workspace }: { workspace: WorkspaceDto }) {
  const t = useT();
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useCurrentUser();
  const remove = useDeleteWorkspace(workspace.id);
  const leave = useRemoveMember(workspace.id);
  const [dialog, setDialog] = useState<'delete' | 'leave' | null>(null);
  const canDelete = can(workspace.myRole, 'workspace:delete');
  const canLeave = can(workspace.myRole, 'member:leave');

  /** Navigate away first, then drop the caches, so no page refetches a workspace we cannot see. */
  const leaveWorkspacePages = () => {
    void navigate('/w', { replace: true });
    forgetWorkspace(queryClient, workspace.id);
  };

  const confirmDelete = async () => {
    try {
      await remove.mutateAsync();
    } catch (error) {
      toast.apiError(error);
      return;
    }
    toast.success('workspace.danger.deleted');
    leaveWorkspacePages();
  };

  const confirmLeave = async () => {
    try {
      await leave.mutateAsync({ userId: user.id, self: true });
    } catch (error) {
      toast.apiError(error);
      return;
    }
    toast.success('workspace.danger.left', { name: workspace.name });
    leaveWorkspacePages();
  };

  return (
    <SettingsSection
      id="danger-heading"
      title={t(canDelete ? 'workspace.danger.delete' : 'workspace.danger.leave')}
      description={canLeave ? undefined : t('workspace.danger.ownerCannotLeave')}
    >
      {canLeave ? (
        <DangerAction
          description={t('workspace.danger.leaveDescription')}
          label={t('workspace.danger.leave')}
          onClick={() => setDialog('leave')}
        />
      ) : null}
      {canDelete ? (
        <DangerAction
          description={t('workspace.danger.deleteDescription')}
          label={t('workspace.danger.delete')}
          onClick={() => setDialog('delete')}
        />
      ) : null}
      <ConfirmDialog
        open={dialog === 'leave'}
        onClose={() => setDialog(null)}
        onConfirm={confirmLeave}
        title={t('workspace.danger.leaveConfirmTitle', { name: workspace.name })}
        message={t('workspace.danger.leaveConfirmMessage')}
        confirmLabel={t('workspace.danger.leave')}
      />
      <ConfirmDialog
        open={dialog === 'delete'}
        onClose={() => setDialog(null)}
        onConfirm={confirmDelete}
        title={t('workspace.danger.deleteConfirmTitle', { name: workspace.name })}
        message={t('workspace.danger.deleteConfirmMessage')}
        confirmLabel={t('workspace.danger.deleteConfirm')}
        confirmText={workspace.name}
      />
    </SettingsSection>
  );
}
