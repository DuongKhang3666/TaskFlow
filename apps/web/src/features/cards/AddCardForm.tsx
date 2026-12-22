import { createCardSchema, LIMITS } from '@taskflow/shared';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button, IconButton } from '../../components/ui/Button';
import { CloseIcon, PlusIcon } from '../../components/ui/icons';
import { Input } from '../../components/ui/Input';
import { useT } from '../../i18n/I18nProvider';
import { zodFormResolver } from '../../lib/form';
import type { BoardActions } from '../boards/types';

const addCardSchema = createCardSchema.pick({ title: true });

interface AddCardValues {
  title: string;
}

/**
 * Quick add at the bottom of a list (US-BOARD-03): Enter creates the card optimistically, the field
 * is cleared and keeps focus for the next one; if the API fails the title comes back. It also opens
 * whenever `openSignal` changes (header button, `n` key).
 */
export function AddCardForm({
  listId,
  openSignal,
  createCard,
}: {
  listId: string;
  openSignal: number;
  createCard: BoardActions['createCard'];
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [seenSignal, setSeenSignal] = useState(openSignal);
  const formRef = useRef<HTMLFormElement>(null);
  const { register, handleSubmit, reset, setValue, getValues, setFocus, formState } = useForm<
    AddCardValues,
    unknown,
    AddCardValues
  >({
    resolver: zodFormResolver(addCardSchema),
    defaultValues: { title: '' },
  });

  if (seenSignal !== openSignal) {
    setSeenSignal(openSignal);
    if (openSignal > 0) {
      setOpen(true);
    }
  }
  useEffect(() => {
    if (openSignal > 0) {
      // Open already: `autoFocus` does not run again.
      formRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      setFocus('title');
    }
  }, [openSignal, setFocus]);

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
      <button
        type="button"
        data-add-card=""
        onClick={() => setOpen(true)}
        className="flex h-10 w-full items-center gap-2.5 rounded-[10px] px-2 text-left text-[15px] font-semibold text-muted transition-colors hover:bg-tone-soft hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
      >
        <PlusIcon width={18} height={18} />
        {t('card.add')}
      </button>
    );
  }

  const close = () => {
    reset({ title: '' });
    setOpen(false);
  };

  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={(event) => void submit(event)}
      className="flex flex-col gap-2 rounded-[10px] bg-tone-soft p-2"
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
