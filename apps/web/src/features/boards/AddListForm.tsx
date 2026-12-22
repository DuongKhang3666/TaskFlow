import { LIMITS, listTitleSchema } from '@taskflow/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button, IconButton } from '../../components/ui/Button';
import { CloseIcon, PlusIcon } from '../../components/ui/icons';
import { Input } from '../../components/ui/Input';
import { useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { zodFormResolver } from '../../lib/form';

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
    resolver: zodFormResolver(listTitleSchema),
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
    <div className={cn('shrink-0', open ? 'w-64' : 'pr-4 sm:pr-8')}>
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
          className="flex flex-col gap-2 rounded-[10px] bg-sunken p-2"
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
        <button
          type="button"
          data-add-list=""
          onClick={() => setOpen(true)}
          className="flex h-[42px] items-center gap-2.5 rounded-[10px] px-3 text-[15px] font-semibold whitespace-nowrap text-muted transition-colors hover:bg-sunken hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
        >
          <PlusIcon width={18} height={18} />
          {t('list.add')}
        </button>
      )}
    </div>
  );
}
