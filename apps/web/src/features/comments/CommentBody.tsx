import type { CommentDto } from '@taskflow/shared';
import { useMemo } from 'react';
import { cn } from '../../lib/cn';
import { splitMentions } from './mention-text';

/**
 * Plain text of a comment (React text, `whitespace-pre-wrap`: HTML shows verbatim) with the
 * mentioned names standing out (US-CARD-07 AC4), the reader's own a little more.
 */
export function CommentBody({
  comment,
  currentUserId,
}: {
  comment: Pick<CommentDto, 'body' | 'mentions'>;
  currentUserId: string;
}) {
  const parts = useMemo(
    () => splitMentions(comment.body, comment.mentions),
    [comment.body, comment.mentions],
  );
  return (
    <p className="text-[15px] leading-relaxed break-words whitespace-pre-wrap text-ink">
      {parts.map((part, index) =>
        part.kind === 'text' ? (
          part.text
        ) : (
          <span
            key={index}
            className={cn(
              'font-semibold text-brand-ink',
              part.user.id === currentUserId && 'rounded bg-brand-soft px-1 py-0.5',
            )}
          >
            {part.text}
          </span>
        ),
      )}
    </p>
  );
}
