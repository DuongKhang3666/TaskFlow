import { createCommentSchema, LIMITS } from '@taskflow/shared';
import type { KeyboardEvent } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Button } from '../../components/ui/Button';
import { TextArea } from '../../components/ui/Input';
import { useFormat, useT } from '../../i18n/I18nProvider';
import { zodFormResolver } from '../../lib/form';

const commentFormSchema = createCommentSchema.pick({ body: true });

interface CommentFormValues {
  body: string;
}

/** The counter appears once the text gets close to the limit. */
const COUNTER_FROM = Math.floor(LIMITS.commentBody * 0.8);

/**
 * Shows `{count}/{max}` near the limit. Exported for the edit form of `CommentItem`.
 */
export function CommentCounter({ length }: { length: number }) {
  const t = useT();
  const format = useFormat();
  if (length < COUNTER_FROM) {
    return null;
  }
  return (
    <span className="ml-auto text-xs text-slate-600">
      {t('comment.counter', {
        count: format.number(length),
        max: format.number(LIMITS.commentBody),
      })}
    </span>
  );
}

/**
 * New comment (US-CARD-05 AC1): plain text, 1-5 000 characters (`createCommentSchema`), sent with
 * the button or Ctrl/Cmd+Enter. The form clears at once (the comment shows on top optimistically);
 * if the server refuses it, the text comes back into an empty form.
 */
export function CommentForm({
  onCreate,
}: {
  /** `onFailed` gives the text back. */
  onCreate: (body: string, onFailed: (body: string) => void) => void;
}) {
  const t = useT();
  const { register, handleSubmit, control, formState, reset, getValues, setValue } =
    useForm<CommentFormValues>({
      resolver: zodFormResolver(commentFormSchema),
      defaultValues: { body: '' },
    });
  const draft = useWatch({ control, name: 'body' });

  const submit = handleSubmit(({ body }) => {
    onCreate(body, (failed) => {
      if (getValues('body').trim() === '') {
        setValue('body', failed);
      }
    });
    reset({ body: '' });
  });

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void submit();
    } else if (event.key === 'Escape' && event.currentTarget.value !== '') {
      // Keep the draft and the modal: Escape only leaves the field.
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.blur();
    }
  };

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-2">
      <TextArea
        label={t('comment.formLabel')}
        hideLabel
        rows={3}
        maxLength={LIMITS.commentBody}
        placeholder={t('comment.placeholder')}
        hint={t('comment.hint')}
        error={formState.errors.body}
        onKeyDown={onKeyDown}
        className="resize-y"
        {...register('body')}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={draft.trim() === ''}>
          {t('comment.submit')}
        </Button>
        <CommentCounter length={draft.length} />
      </div>
    </form>
  );
}
