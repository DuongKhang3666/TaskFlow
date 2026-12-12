import { LIMITS, updateListSchema } from '@taskflow/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button, IconButton } from '../../components/ui/Button';
import { CloseIcon } from '../../components/ui/icons';
import { Input } from '../../components/ui/Input';
import { useT } from '../../i18n/I18nProvider';
import { zodFormResolver } from '../../lib/form';
import { PlusIcon } from './icons';

interface AddListValues {
  title: string;
}

/** "Add a list" at the end of the board (US-BOARD-02 AC1): optimistic, keeps focus for the next. */
export function AddListForm({ onCreate }: { onCreate: (title: string) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { register, handleSubmit, reset, setFocus, formState } = useForm<
    AddListValues,
    unknown,
    AddListValues
  >({
    resolver: zodFormResolver(updateListSchema),
    defaultValues: { title: '' },
  });

  const submit = handleSubmit(({ title }) => {
    reset({ title: '' });
    setFocus('title');
    onCreate(title);
  });

  const close = () => {
    reset({ title: '' });
    setOpen(false);
  };

  return (
    <div className="w-72 shrink-0">
      {open ? (
        <form
          noValidate
          onSubmit={(event) => void submit(event)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              close();
            }
          }}
          className="flex flex-col gap-2 rounded-xl bg-slate-100 p-2 shadow-sm"
        >
          <Input
            label={t('list.titleLabel')}
            hideLabel
            placeholder={t('list.titlePlaceholder')}
            maxLength={LIMITS.listTitle}
            autoFocus
            autoComplete="off"
            error={formState.errors.title?.type === 'too_big' ? formState.errors.title : undefined}
            {...register('title')}
          />
          <div className="flex items-center gap-1">
            <Button type="submit" size="sm">
              {t('list.add')}
            </Button>
            <IconButton label={t('list.cancelAdd')} onClick={close}>
              <CloseIcon />
            </IconButton>
          </div>
        </form>
      ) : (
        <Button
          variant="secondary"
          fullWidth
          className="justify-start bg-white/80"
          onClick={() => setOpen(true)}
        >
          <PlusIcon />
          {t('list.add')}
        </Button>
      )}
    </div>
  );
}
