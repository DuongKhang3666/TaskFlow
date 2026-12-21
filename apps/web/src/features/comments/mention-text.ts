import type { UserSummary } from '@taskflow/shared';

/**
 * Pure text rules of `@mention` (US-CARD-07, ADR-28): a comment body stays plain text and holds
 * `@<display name>`; who was mentioned travels next to it as user ids. React-free.
 */

export type MentionCandidate = Pick<UserSummary, 'id' | 'name'>;

/** Longest display name plus some room: a longer text after `@` is not a search any more. */
const MAX_QUERY_LENGTH = 60;

const WORD_CHAR = /[\p{L}\p{N}_]/u;

/** Lower case without accents ("Bình" -> "binh", "Đức" -> "duc") for the member filter. */
export function foldText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đĐ]/g, 'd')
    .toLocaleLowerCase();
}

export interface MentionQuery {
  /** Index of the `@`. */
  start: number;
  /** Text between the `@` and the caret (names may contain spaces). */
  query: string;
}

/** An `@` inside a word (an e-mail address) does not start a mention. */
function startsMention(text: string, at: number): boolean {
  return text[at] === '@' && (at === 0 || !WORD_CHAR.test(text[at - 1] ?? ''));
}

/** The mention being typed right before the caret, or `null`. */
export function mentionQueryAt(text: string, caret: number): MentionQuery | null {
  const start = text.lastIndexOf('@', caret - 1);
  if (start === -1 || caret <= start || !startsMention(text, start)) {
    return null;
  }
  const query = text.slice(start + 1, caret);
  return query.length > MAX_QUERY_LENGTH || /^\s|\n/.test(query) ? null : { start, query };
}

/**
 * Members whose name matches, accents and case ignored: names starting with the query first, then
 * names with a word starting with it (Vietnamese given names come last), then the rest.
 */
export function filterMentionCandidates<T extends MentionCandidate>(
  members: readonly T[],
  query: string,
): T[] {
  const needle = foldText(query);
  const rank = (name: string): number => {
    const folded = foldText(name);
    if (folded.startsWith(needle)) return 0;
    if (folded.includes(` ${needle}`)) return 1;
    return folded.includes(needle) ? 2 : 3;
  };
  return members
    .map((member, index) => ({ member, index, rank: rank(member.name) }))
    .filter((entry) => entry.rank < 3)
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.member);
}

/** Replaces the typed `@query` by `@<name> ` and says where the caret goes. */
export function insertMention(
  text: string,
  { start, query }: MentionQuery,
  name: string,
): { text: string; caret: number } {
  const after = text.slice(start + 1 + query.length);
  const mention = `@${name}${/^\s/.test(after) ? '' : ' '}`;
  const caret = start + mention.length + (/^\s/.test(after) ? 1 : 0);
  return { text: text.slice(0, start) + mention + after, caret };
}

export type MentionPart<T> =
  { kind: 'text'; text: string } | { kind: 'mention'; text: string; user: T };

/**
 * Splits a body into plain text and `@<name>` of `users` (longest name first, whole names only:
 * "@An" is not found inside "@Anh"). The parts always join back to the same body.
 */
export function splitMentions<T extends MentionCandidate>(
  body: string,
  users: readonly T[],
): MentionPart<T>[] {
  const byLength = users
    .filter((user) => user.name !== '')
    .sort((a, b) => b.name.length - a.name.length);
  const parts: MentionPart<T>[] = [];
  let textStart = 0;
  let index = body.indexOf('@');
  while (index !== -1) {
    const at = index;
    const user = startsMention(body, at)
      ? byLength.find(
          ({ name }) =>
            body.startsWith(name, at + 1) && !WORD_CHAR.test(body[at + 1 + name.length] ?? ''),
        )
      : undefined;
    if (user) {
      if (at > textStart) {
        parts.push({ kind: 'text', text: body.slice(textStart, at) });
      }
      textStart = at + 1 + user.name.length;
      parts.push({ kind: 'mention', text: body.slice(at, textStart), user });
    }
    index = body.indexOf('@', user ? textStart : at + 1);
  }
  if (textStart < body.length) {
    parts.push({ kind: 'text', text: body.slice(textStart) });
  }
  return parts;
}

/**
 * Ids to send as `mentionedUserIds`: only people whose `@<name>` is still in the text. A name
 * typed by hand counts too, unless several members share it; the one picked from the list
 * (or already mentioned before an edit) then decides.
 */
export function mentionedUserIds(
  body: string,
  picked: readonly MentionCandidate[],
  members: readonly MentionCandidate[],
  max: number,
): string[] {
  const ids = new Set<string>();
  for (const part of splitMentions(body, [...picked, ...members])) {
    if (part.kind !== 'mention') {
      continue;
    }
    const { name } = part.user;
    const chosen = picked.filter((user) => user.name === name);
    const matches =
      chosen.length > 0 ? chosen : members.filter((member) => member.name === name);
    if (chosen.length > 0 || matches.length === 1) {
      matches.forEach((user) => ids.add(user.id));
    }
  }
  return [...ids].slice(0, max);
}
