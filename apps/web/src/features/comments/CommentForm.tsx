import { type BoardMemberDto, createCommentSchema, LIMITS } from '@taskflow/shared';
import type { KeyboardEvent } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { Button } from '../../components/ui/Button';
import { useFormat, useT } from '../../i18n/I18nProvider';
import { zodFormResolver } from '../../lib/form';
import { MentionTextArea } from './MentionTextArea';
import { type CommentDraft, useMentionForm } from './use-mention-form';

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
    <span className="ml-auto text-sm text-muted">
      {t('comment.counter', {
        count: format.number(length),
        max: format.number(LIMITS.commentBody),
      })}
    </span>
  );
}

/**
 * New comment (US-CARD-05 AC1): plain text, 1-5 000 characters (`createCommentSchema`), sent with
 * the button or Ctrl/Cmd+Enter. One line that grows with the text; `@` lists the members
 * (US-CARD-07). The form clears at once (the comment shows on top optimistically); if the server
 * refuses it, the text comes back into an empty form.
 */
export function CommentForm({
  members,
  currentUserId,
  onCreate,
}: {
  members: readonly BoardMemberDto[];
  currentUserId: string;
  /** `onFailed` gives the text back. */
  onCreate: (draft: CommentDraft, onFailed: (body: string) => void) => void;
}) {
  const t = useT();
  const { handleSubmit, control, formState, reset, getValues, setValue } =
    useForm<CommentFormValues>({
      resolver: zodFormResolver(commentFormSchema),
      defaultValues: { body: '' },
    });
  const draft = useWatch({ control, name: 'body' });
  const { candidates, onPick, toDraft, takePicks, restorePicks } = useMentionForm(
    members,
    currentUserId,
  );

  const submit = handleSubmit(({ body }) => {
    const comment = toDraft(body);
    const picks = takePicks();
    onCreate(comment, (failed) => {
      if (getValues('body').trim() === '') {
        setValue('body', failed);
        restorePicks(picks);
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
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-1.5">
      <div className="flex items-start gap-2.5">
        <div className="min-w-0 flex-1">
          <Controller
            control={control}
            name="body"
            render={({ field }) => (
              <MentionTextArea
                value={field.value}
                onValueChange={field.onChange}
                onBlur={field.onBlur}
                name={field.name}
                members={candidates}
                onPick={onPick}
                label={t('comment.formLabel')}
                hideLabel
                rows={1}
                maxLength={LIMITS.commentBody}
                placeholder={t('comment.placeholder')}
                error={formState.errors.body}
                onKeyDown={onKeyDown}
                className="field-sizing-content max-h-60 min-h-12 resize-none px-4 py-2.5 text-[15px] leading-relaxed"
              />
            )}
          />
        </div>
        <Button
          type="submit"
          disabled={draft.trim() === ''}
          title={t('comment.hint')}
          className="h-12 shrink-0 px-5"
        >
          {t('comment.submit')}
        </Button>
      </div>
      <CommentCounter length={draft.length} />
    </form>
  );
}
