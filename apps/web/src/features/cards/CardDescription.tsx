import { LIMITS, updateCardSchema } from '@taskflow/shared';
import { type KeyboardEvent, useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { TextArea } from '../../components/ui/Input';
import { useFormat, useT } from '../../i18n/I18nProvider';
import { zodFormResolver } from '../../lib/form';
import { DescriptionSkeleton } from './CardSkeletons';

const descriptionSchema = updateCardSchema.pick({ description: true });

interface DescriptionInput {
  description?: string | null;
}
interface DescriptionOutput {
  description?: string | null;
}

/**
 * Plain-text card description (US-CARD-01): shown with `whitespace-pre-wrap` as React text, so
 * HTML is displayed verbatim and never executed (AC2). Save with the button or Ctrl/Cmd+Enter,
 * cancel with Escape (which then does not close the modal). A description changed by someone
 * else while editing never overwrites the draft; a note says so.
 */
export function CardDescription({
  description,
  loading,
  canWrite,
  onSave,
}: {
  /** `undefined` while the card detail loads. */
  description: string | null | undefined;
  loading: boolean;
  canWrite: boolean;
  /** Normalised by `updateCardSchema`: blank -> `null`. */
  onSave: (description: string | null) => void;
}) {
  const t = useT();
  const headingId = useId();
  const [editing, setEditing] = useState(false);
  // The description the draft started from: detects concurrent edits while the editor is open.
  const [base, setBase] = useState<string | null>(null);

  const startEditing = () => {
    setBase(description ?? null);
    setEditing(true);
  };

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <h3 id={headingId} className="text-[17px] font-semibold text-ink">
          {t('card.description.title')}
        </h3>
        {canWrite && !editing && description ? (
          <button
            type="button"
            aria-label={t('card.description.edit')}
            onClick={startEditing}
            className="rounded text-[15px] font-semibold text-brand-ink underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            {t('common.edit')}
          </button>
        ) : null}
      </div>
      {editing ? (
        <DescriptionEditor
          initial={base ?? ''}
          changedRemotely={description !== undefined && description !== base}
          onSave={(value) => {
            if (value !== base) {
              onSave(value);
            }
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      ) : loading ? (
        <DescriptionSkeleton />
      ) : description ? (
        <p className="text-[15px] leading-relaxed break-words whitespace-pre-wrap text-ink">
          {description}
        </p>
      ) : description === undefined ? null : canWrite ? (
        <button
          type="button"
          onClick={startEditing}
          className="min-h-12 rounded-[10px] bg-sunken px-4 py-3 text-left text-[15px] text-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-brand"
        >
          {t('card.description.placeholder')}
        </button>
      ) : (
        <p className="text-[15px] text-muted">{t('card.description.empty')}</p>
      )}
    </section>
  );
}

function DescriptionEditor({
  initial,
  changedRemotely,
  onSave,
  onCancel,
}: {
  initial: string;
  changedRemotely: boolean;
  onSave: (description: string | null) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const format = useFormat();
  const { register, handleSubmit, control, formState } = useForm<
    DescriptionInput,
    unknown,
    DescriptionOutput
  >({
    resolver: zodFormResolver(descriptionSchema),
    defaultValues: { description: initial },
  });
  const draft = useWatch({ control, name: 'description' }) ?? '';

  const submit = handleSubmit((values) => onSave(values.description ?? null));

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void submit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation(); // cancel the edit, keep the modal open
      onCancel();
    }
  };

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-2">
      {changedRemotely ? <Alert tone="info">{t('card.description.changedRemotely')}</Alert> : null}
      <TextArea
        label={t('card.description.label')}
        hideLabel
        rows={8}
        maxLength={LIMITS.cardDescription}
        autoFocus
        hint={t('card.description.hint')}
        error={formState.errors.description}
        onKeyDown={onKeyDown}
        className="resize-y text-[15px] leading-relaxed"
        {...register('description')}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm">
          {t('common.save')}
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <span className="ml-auto text-sm text-muted">
          {t('card.description.counter', {
            count: format.number(draft.length),
            max: format.number(LIMITS.cardDescription),
          })}
        </span>
      </div>
    </form>
  );
}
