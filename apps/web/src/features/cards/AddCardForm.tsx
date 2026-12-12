import { createCardSchema, LIMITS } from '@taskflow/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button, IconButton } from '../../components/ui/Button';
import { CloseIcon } from '../../components/ui/icons';
import { Input } from '../../components/ui/Input';
import { useT } from '../../i18n/I18nProvider';
import { zodFormResolver } from '../../lib/form';
import { PlusIcon } from '../boards/icons';
import type { BoardActions } from '../boards/types';

const addCardSchema = createCardSchema.pick({ title: true });

interface AddCardValues {
  title: string;
}

/**
 * Quick add at the bottom of a list (US-BOARD-03): Enter creates the card optimistically, the field
 * is cleared and keeps focus for the next one; if the API fails the title comes back.
 */
export function AddCardForm({
  listId,
  createCard,
}: {
  listId: string;
  createCard: BoardActions['createCard'];
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { register, handleSubmit, reset, setValue, getValues, setFocus, formState } = useForm<
    AddCardValues,
    unknown,
    AddCardValues
  >({
    resolver: zodFormResolver(addCardSchema),
    defaultValues: { title: '' },
  });

  const submit = handleSubmit(({ title }) => {
    reset({ title: '' });
    setFocus('title');
    createCard(listId, title, (failedTitle) => {
      // Give the text back unless the user already typed the next card.
      if (getValues('title').trim() === '') {
        setOpen(true);
        setValue('title', failedTitle);
      }
    });
  });

  if (!open) {
    return (
      <Button
        variant="ghost"
        size="sm"
        data-add-card=""
        fullWidth
        className="justify-start text-slate-700"
        onClick={() => setOpen(true)}
      >
        <PlusIcon />
        {t('card.add')}
      </Button>
    );
  }

  const close = () => {
    reset({ title: '' });
    setOpen(false);
  };

  return (
    <form
      noValidate
      onSubmit={(event) => void submit(event)}
      className="flex flex-col gap-2"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      <Input
        label={t('card.titleLabel')}
        hideLabel
        placeholder={t('card.titlePlaceholder')}
        maxLength={LIMITS.cardTitle}
        autoFocus
        autoComplete="off"
        error={formState.errors.title?.type === 'too_big' ? formState.errors.title : undefined}
        {...register('title')}
      />
      <div className="flex items-center gap-1">
        <Button type="submit" size="sm">
          {t('card.add')}
        </Button>
        <IconButton label={t('card.cancelAdd')} onClick={close}>
          <CloseIcon />
        </IconButton>
      </div>
    </form>
  );
}
