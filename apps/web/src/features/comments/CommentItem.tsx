import { type CommentDto, LIMITS, updateCommentSchema } from '@taskflow/shared';
import { type KeyboardEvent, memo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { TextArea } from '../../components/ui/Input';
import { useFormat, useT } from '../../i18n/I18nProvider';
import { zodFormResolver } from '../../lib/form';
import { useNow } from '../boards/now-context';
import { CommentCounter } from './CommentForm';
import { isEdited } from './comments-cache';

export interface CommentItemProps {
  comment: CommentDto;
  /** Created by this tab, the server has not answered yet. */
  pending: boolean;
  canEdit: boolean;
  canDelete: boolean;
  /** Stable callbacks (the list re-renders only the comments that changed). */
  onEdit: (comment: CommentDto, body: string) => void;
  onDelete: (comment: CommentDto) => void;
}

/**
 * One comment: author, relative time (exact time on hover), "(edited)" when `updatedAt > createdAt`
 * (US-CARD-05 AC4), and the plain-text body rendered as React text with `whitespace-pre-wrap`
 * (HTML is shown verbatim, never executed). Edit is author-only; delete follows `comment:delete`
 * (author, or OWNER/ADMIN). Both only hide buttons: the API checks again (AC3).
 */
export const CommentItem = memo(function CommentItem({
  comment,
  pending,
  canEdit,
  canDelete,
  onEdit,
  onDelete,
}: CommentItemProps) {
  const t = useT();
  const format = useFormat();
  const now = useNow();
  const [editing, setEditing] = useState(false);
  const name = comment.author.name;

  return (
    <li data-comment-id={comment.id} className="flex gap-3">
      <Avatar name={name} src={comment.author.avatarUrl} size="sm" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className="font-medium text-slate-900">{name}</span>
          <time
            dateTime={comment.createdAt}
            title={format.dateTime(comment.createdAt)}
            className="text-xs text-slate-600"
          >
            {format.relativeTime(comment.createdAt, now || undefined)}
          </time>
          {isEdited(comment) ? (
            <span className="text-xs text-slate-600" title={format.dateTime(comment.updatedAt)}>
              {t('comment.edited')}
            </span>
          ) : null}
          {pending ? (
            <span role="status" className="text-xs text-slate-600">
              {t('comment.sending')}
            </span>
          ) : null}
        </p>
        {editing ? (
          <CommentEditor
            initial={comment.body}
            onSave={(body) => {
              setEditing(false);
              if (body !== comment.body) {
                onEdit(comment, body);
              }
            }}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <p className="rounded-md bg-slate-50 px-3 py-2 text-sm break-words whitespace-pre-wrap text-slate-900">
            {comment.body}
          </p>
        )}
        {!editing && (canEdit || canDelete) ? (
          <div className="flex gap-3 text-xs">
            {canEdit ? (
              <button
                type="button"
                onClick={() => setEditing(true)}
                aria-label={t('comment.editAria')}
                className="font-medium text-slate-700 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                {t('common.edit')}
              </button>
            ) : null}
            {canDelete ? (
              <button
                type="button"
                onClick={() => onDelete(comment)}
                aria-label={t('comment.deleteAria', { name })}
                className="font-medium text-red-700 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-red-600"
              >
                {t('common.delete')}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
});

interface EditValues {
  body: string;
}

/** Inline edit of one's own comment: Ctrl/Cmd+Enter saves, Escape cancels (the modal stays). */
function CommentEditor({
  initial,
  onSave,
  onCancel,
}: {
  initial: string;
  /** Trimmed by `updateCommentSchema`. */
  onSave: (body: string) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const { register, handleSubmit, control, formState } = useForm<EditValues>({
    resolver: zodFormResolver(updateCommentSchema),
    defaultValues: { body: initial },
  });
  const draft = useWatch({ control, name: 'body' });
  const submit = handleSubmit(({ body }) => onSave(body));

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void submit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }
  };

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-2">
      <TextArea
        label={t('comment.editLabel')}
        hideLabel
        rows={3}
        maxLength={LIMITS.commentBody}
        autoFocus
        hint={t('comment.editHint')}
        error={formState.errors.body}
        onKeyDown={onKeyDown}
        className="resize-y"
        {...register('body')}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm">
          {t('common.save')}
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <CommentCounter length={draft.length} />
      </div>
    </form>
  );
}
