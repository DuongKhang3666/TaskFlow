import { type BoardMemberDto, LIMITS, type UserSummary } from '@taskflow/shared';
import { useCallback, useMemo, useRef } from 'react';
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
  currentUserId: string,
  initial: readonly UserSummary[] = [],
) {
  const picked = useRef<readonly MentionCandidate[]>(initial);

  /** Offered in the list: mentioning yourself would notify nobody. */
  const candidates = useMemo(
    () => members.filter((member) => member.userId !== currentUserId),
    [members, currentUserId],
  );

  /** The latest pick goes last. */
  const onPick = useCallback((user: MentionCandidate) => {
    picked.current = [...picked.current.filter((item) => item.id !== user.id), user];
  }, []);

  const toDraft = useCallback(
    (body: string): CommentDraft => {
      const people = new Map<string, UserSummary>(initial.map((user) => [user.id, user]));
      for (const { userId, name, avatarUrl } of members) {
        people.set(userId, { id: userId, name, avatarUrl });
      }
      // Matched against everyone, yourself included: a name you share with someone else is
      // ambiguous when typed by hand and must not silently mean the other one.
      const everyone = members.map(({ userId, name }) => ({ id: userId, name }));
      const ids = mentionedUserIds(body, picked.current, everyone)
        .filter((id) => id !== currentUserId)
        .slice(0, LIMITS.commentMentions);
      return { body, mentions: ids.flatMap((id) => people.get(id) ?? []) };
    },
    [members, currentUserId, initial],
  );

  /** The text was sent: its picks go with it and must not decide about the next comment. */
  const takePicks = useCallback(() => {
    const taken = picked.current;
    picked.current = [];
    return taken;
  }, []);

  /** The text came back (the server refused it), and its picks with it. */
  const restorePicks = useCallback((picks: readonly MentionCandidate[]) => {
    picked.current = picks;
  }, []);

  return { candidates, onPick, toDraft, takePicks, restorePicks };
}
