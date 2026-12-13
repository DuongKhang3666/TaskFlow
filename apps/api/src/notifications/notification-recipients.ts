/**
 * Pure recipient rules of spec 5.7 (no I/O, unit tested). The listener loads the current members
 * of the workspace and passes them in as `memberIds`.
 */

/** Longest `commentExcerpt` stored in a COMMENT_ADDED snapshot (spec 5.7). */
export const COMMENT_EXCERPT_MAX = 140;

export interface RecipientFilter {
  /** Who caused the event; never notified (US-NOTI-01 AC2). `null` for scheduler events. */
  actorId: string | null;
  /** Users that are members of the workspace right now. */
  memberIds: ReadonlySet<string>;
}

/**
 * Generic rule: keep candidates that are current members, drop the actor and duplicates.
 * The order of first appearance is kept so the result is deterministic.
 */
export function computeRecipients(
  candidates: ReadonlyArray<string | null | undefined>,
  { actorId, memberIds }: RecipientFilter,
): string[] {
  const recipients = new Set<string>();
  for (const candidate of candidates) {
    if (candidate && candidate !== actorId && memberIds.has(candidate)) {
      recipients.add(candidate);
    }
  }
  return [...recipients];
}

/** CARD_ASSIGNED: the assignee, unless they assigned themselves. */
export function cardAssignedRecipients(assigneeId: string, filter: RecipientFilter): string[] {
  return computeRecipients([assigneeId], filter);
}

/** COMMENT_ADDED: assignees + card creator, minus the comment author, current members only. */
export function commentAddedRecipients(
  card: { assigneeIds: readonly string[]; createdById: string | null },
  filter: RecipientFilter,
): string[] {
  return computeRecipients([...card.assigneeIds, card.createdById], filter);
}

/**
 * CARD_DUE_SOON: the assignees that are still members; when there is none, the card creator if
 * they are still a member. There is no actor (scheduler event).
 */
export function dueSoonRecipients(
  card: { assigneeIds: readonly string[]; createdById: string | null },
  memberIds: ReadonlySet<string>,
): string[] {
  const filter: RecipientFilter = { actorId: null, memberIds };
  const assignees = computeRecipients(card.assigneeIds, filter);
  return assignees.length > 0 ? assignees : computeRecipients([card.createdById], filter);
}

/**
 * Single-line excerpt of a comment body, at most COMMENT_EXCERPT_MAX characters (code points, so
 * an emoji is never cut in half). Longer bodies end with an ellipsis inside the limit.
 */
export function commentExcerpt(body: string, max: number = COMMENT_EXCERPT_MAX): string {
  const chars = Array.from(body.replace(/\s+/g, ' ').trim());
  if (chars.length <= max) {
    return chars.join('');
  }
  return `${chars
    .slice(0, max - 1)
    .join('')
    .trimEnd()}…`;
}
