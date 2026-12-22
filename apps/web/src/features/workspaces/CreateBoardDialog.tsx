import {
  BOARD_COLORS,
  type CreateBoardInput,
  createBoardSchema,
  DEFAULT_BOARD_COLOR,
  LIMITS,
} from '@taskflow/shared';
import { useId } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import type { z } from 'zod';
import { Button } from '../../components/ui/Button';
import { ColorPicker } from '../../components/ui/ColorPicker';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toaster';
import { useT } from '../../i18n/I18nProvider';
import { applyApiErrorOrToast, zodFormResolver } from '../../lib/form';
import { BOARD_COLOR_LABEL_KEYS } from '../../lib/board-colors';
import { useCreateBoard } from './queries';

const FIELDS = ['title', 'color'] as const;

/** US-BOARD-01 AC1 (create side): title 1-80, optional color from the palette. */
export function CreateBoardDialog({
  open,
  workspaceId,
  onClose,
  onCreated,
}: {
  open: boolean;
  workspaceId: string;
  onClose: () => void;
  onCreated: (boardId: string) => void;
}) {
  const t = useT();
  const toast = useToast();
  const formId = useId();
  const create = useCreateBoard(workspaceId);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    control,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof createBoardSchema>, unknown, CreateBoardInput>({
    resolver: zodFormResolver(createBoardSchema),
    defaultValues: { title: '', color: DEFAULT_BOARD_COLOR },
  });
  const selected = useWatch({ control, name: 'color' }) ?? DEFAULT_BOARD_COLOR;

  const onSubmit = handleSubmit(async (values) => {
    try {
      const board = await create.mutateAsync(values);
      toast.success('workspace.boards.createSuccess', { title: board.title });
      onCreated(board.id);
    } catch (error) {
      applyApiErrorOrToast(error, setError, { fields: FIELDS }, toast);
    }
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('workspace.boards.createTitle')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={isSubmitting}>
            {t('workspace.boards.createSubmit')}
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
          label={t('workspace.boards.fieldTitle')}
          maxLength={LIMITS.boardTitle}
          autoComplete="off"
          error={errors.title}
          {...register('title')}
        />
        <ColorPicker
          label={t('workspace.boards.fieldColor')}
          colors={BOARD_COLORS}
          value={selected}
          onChange={(color) => setValue('color', color)}
          labelFor={(color) => t(BOARD_COLOR_LABEL_KEYS[color])}
        />
      </form>
    </Modal>
  );
}
