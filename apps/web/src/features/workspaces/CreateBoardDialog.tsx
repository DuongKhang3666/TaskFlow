import {
  BOARD_COLORS,
  type BoardColor,
  type CreateBoardInput,
  createBoardSchema,
  DEFAULT_BOARD_COLOR,
  LIMITS,
} from '@taskflow/shared';
import { useId } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import type { z } from 'zod';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toaster';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { applyApiErrorOrToast, zodFormResolver } from '../../lib/form';
import { BOARD_COLOR_CLASSES, BOARD_COLOR_LABEL_KEYS } from '../../lib/board-colors';
import { useCreateBoard } from './queries';

const FIELDS = ['title', 'color'] as const;

/** US-BOARD-01 AC1 (create side): title 1-80, optional color from the palette. */
export function CreateBoardDialog({
  workspaceId,
  onClose,
  onCreated,
}: {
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
    control,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof createBoardSchema>, unknown, CreateBoardInput>({
    resolver: zodFormResolver(createBoardSchema),
    defaultValues: { title: '', color: DEFAULT_BOARD_COLOR },
  });
  const selected: BoardColor = useWatch({ control, name: 'color' }) ?? DEFAULT_BOARD_COLOR;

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
      open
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
        className="flex flex-col gap-4"
      >
        <Input
          label={t('workspace.boards.fieldTitle')}
          maxLength={LIMITS.boardTitle}
          autoComplete="off"
          error={errors.title}
          {...register('title')}
        />
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium text-slate-800">
            {t('workspace.boards.fieldColor')}
          </legend>
          <div className="flex flex-wrap gap-2">
            {BOARD_COLORS.map((color) => (
              <label
                key={color}
                className="cursor-pointer"
                title={t(BOARD_COLOR_LABEL_KEYS[color])}
              >
                <input
                  type="radio"
                  value={color}
                  className="peer sr-only"
                  aria-label={t(BOARD_COLOR_LABEL_KEYS[color])}
                  {...register('color')}
                />
                <span
                  className={cn(
                    'block size-9 rounded-md ring-offset-2 peer-checked:ring-2 peer-checked:ring-slate-900',
                    'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-blue-600',
                    BOARD_COLOR_CLASSES[color],
                  )}
                />
              </label>
            ))}
          </div>
        </fieldset>
        <div aria-hidden="true" className={cn('h-12 rounded-md', BOARD_COLOR_CLASSES[selected])} />
      </form>
    </Modal>
  );
}
