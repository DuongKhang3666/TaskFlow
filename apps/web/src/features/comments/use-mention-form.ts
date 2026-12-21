import { type BoardMemberDto, LIMITS, type UserSummary } from '@taskflow/shared';
import { useCallback, useRef } from 'react';
import { type MentionCandidate, mentionedUserIds } from './mention-text';

export interface CommentDraft {
  /** Trimmed by the comment schemas. */
  body: string;
  mentions: UserSummary[];
}

/**
 * Who a comment mentions when it is sent (US-CARD-07 AC2): the people picked from the list (or
 * mentioned before an edit) whose name is still in the text, plus names typed by hand.
 */
export function useMentionForm(
  members: readonly BoardMemberDto[],
  initial: readonly UserSummary[] = [],
) {
  const picked = useRef<MentionCandidate[]>([...initial]);
  const onPick = useCallback((user: MentionCandidate) => {
    picked.current = [...picked.current.filter((item) => item.id !== user.id), user];
  }, []);
  const toDraft = useCallback(
    (body: string): CommentDraft => {
      const people = new Map<string, UserSummary>(initial.map((user) => [user.id, user]));
      for (const { userId, name, avatarUrl } of members) {
        people.set(userId, { id: userId, name, avatarUrl });
      }
      const candidates = members.map(({ userId, name }) => ({ id: userId, name }));
      const ids = mentionedUserIds(body, picked.current, candidates, LIMITS.commentMentions);
      return { body, mentions: ids.flatMap((id) => people.get(id) ?? []) };
    },
    [members, initial],
  );
  return { onPick, toDraft };
}
