import { type CreateWorkspaceInput, createWorkspaceSchema, LIMITS } from '@taskflow/shared';
import { useId } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Button } from '../../components/ui/Button';
import { Input, TextArea } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toaster';
import { useT } from '../../i18n/I18nProvider';
import { applyApiErrorOrToast, zodFormResolver } from '../../lib/form';
import { useCreateWorkspace } from './queries';

const FIELDS = ['name', 'description'] as const;

/** US-WS-01: name 1-60, optional description <= 500. Navigates via `onCreated`. */
export function CreateWorkspaceDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (workspaceId: string) => void;
}) {
  const t = useT();
  const toast = useToast();
  const formId = useId();
  const create = useCreateWorkspace();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof createWorkspaceSchema>, unknown, CreateWorkspaceInput>({
    resolver: zodFormResolver(createWorkspaceSchema),
    defaultValues: { name: '', description: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const workspace = await create.mutateAsync(values);
      toast.success('workspace.create.success', { name: workspace.name });
      onCreated(workspace.id);
    } catch (error) {
      applyApiErrorOrToast(error, setError, { fields: FIELDS }, toast);
    }
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('workspace.create.title')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={isSubmitting}>
            {t('workspace.create.submit')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => void onSubmit(event)}
        noValidate
        className="flex flex-col gap-5"
      >
        <Input
          label={t('workspace.fields.name')}
          maxLength={LIMITS.workspaceName}
          autoComplete="off"
          error={errors.name}
          {...register('name')}
        />
        <TextArea
          label={t('workspace.fields.description')}
          hint={t('workspace.fields.descriptionHint')}
          maxLength={LIMITS.workspaceDescription}
          error={errors.description}
          {...register('description')}
        />
      </form>
    </Modal>
  );
}
