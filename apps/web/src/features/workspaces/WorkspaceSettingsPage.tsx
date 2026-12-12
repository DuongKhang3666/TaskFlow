import {
  can,
  LIMITS,
  type UpdateWorkspaceInput,
  updateWorkspaceSchema,
  type WorkspaceDto,
} from '@taskflow/shared';
import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import type { z } from 'zod';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Input, TextArea } from '../../components/ui/Input';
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

function Section({
  titleId,
  title,
  children,
}: {
  titleId: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
    >
      <h2 id={titleId} className="text-lg font-semibold text-slate-900">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** `/w/:workspaceId/settings`: info, members, invitations and the danger zone (US-WS-03..06). */
export function WorkspaceSettingsPage() {
  return (
    <WorkspaceShell>
      {(workspace) => (
        <div className="flex flex-col gap-6">
          <GeneralSection workspace={workspace} />
          <MembersPanel workspace={workspace} />
          {can(workspace.myRole, 'invitation:manage') ? (
            <InvitationsPanel workspace={workspace} />
          ) : null}
          <DangerZone workspace={workspace} />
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
    <Section titleId="general-heading" title={t('workspace.settings.general')}>
      {editable ? null : <Alert tone="info">{t('workspace.settings.readOnly')}</Alert>}
      <form
        onSubmit={(event) => void onSubmit(event)}
        noValidate
        className="flex max-w-xl flex-col gap-4"
      >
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
    </Section>
  );
}

function DangerZone({ workspace }: { workspace: WorkspaceDto }) {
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
    <Section titleId="danger-heading" title={t('workspace.danger.title')}>
      <div className="flex flex-col gap-4 divide-y divide-slate-200">
        {canLeave ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="font-medium text-slate-900">{t('workspace.danger.leaveTitle')}</h3>
              <p className="text-sm text-slate-700">{t('workspace.danger.leaveDescription')}</p>
            </div>
            <Button variant="danger" onClick={() => setDialog('leave')}>
              {t('workspace.danger.leave')}
            </Button>
          </div>
        ) : (
          <p className="text-sm text-slate-700">{t('workspace.danger.ownerCannotLeave')}</p>
        )}
        {canDelete ? (
          <div className="flex flex-col gap-2 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="font-medium text-slate-900">{t('workspace.danger.deleteTitle')}</h3>
              <p className="text-sm text-slate-700">{t('workspace.danger.deleteDescription')}</p>
            </div>
            <Button variant="danger" onClick={() => setDialog('delete')}>
              {t('workspace.danger.delete')}
            </Button>
          </div>
        ) : null}
      </div>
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
    </Section>
  );
}
