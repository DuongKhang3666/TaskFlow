import type { CardDetailDto, CardSummaryDto, UpdateCardInput } from '@taskflow/shared';
import { sameItems } from '../boards/board-view';

/**
 * Pure, React-free field updates shared by the `['board', id]` card summaries and the
 * `['card', id]` detail (WP 2.2). Every function returns the SAME object when nothing changes.
 * Optimistic patches never touch `updatedAt` (see board-cache.ts): any server value wins.
 */

/** Fields a card mutation may change optimistically. `description` only exists on the detail. */
export interface CardFieldPatch {
  title?: string;
  dueAt?: string | null;
  completedAt?: string | null;
  hasDescription?: boolean;
  assigneeIds?: string[];
  labelIds?: string[];
  description?: string | null;
}

export type CardField = keyof CardFieldPatch;

type CardLike = CardSummaryDto & { description?: string | null };

function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return sameItems(a, b);
  }
  return a === b;
}

/**
 * Applies `patch` to a summary or a detail. `description` is only written to objects that already
 * have the field (the detail), so board summaries never grow a `description` key.
 */
export function patchCardFields<T extends CardLike>(card: T, patch: CardFieldPatch): T {
  let next: T | null = null;
  for (const key of Object.keys(patch) as CardField[]) {
    const value = patch[key];
    if (value === undefined || (key === 'description' && !('description' in card))) {
      continue;
    }
    if (!sameValue(card[key], value)) {
      next ??= { ...card };
      (next as CardFieldPatch)[key] = value as never;
    }
  }
  return next ?? card;
}

/**
 * What a `PATCH /cards/:cardId` body changes, as card fields (spec 8.6): `completed: true` sets
 * `completedAt` to now unless the card is already completed, `false` clears it; a description
 * (already normalised by `updateCardSchema`: blank -> null) also drives `hasDescription`.
 */
export function fieldsFromUpdate(
  input: UpdateCardInput,
  current: Pick<CardSummaryDto, 'completedAt'>,
  now: string,
): CardFieldPatch {
  const patch: CardFieldPatch = {};
  if (input.title !== undefined) {
    patch.title = input.title;
  }
  if (input.dueAt !== undefined) {
    patch.dueAt = input.dueAt === null ? null : new Date(input.dueAt).toISOString();
  }
  if (input.completed !== undefined) {
    patch.completedAt = input.completed ? (current.completedAt ?? now) : null;
  }
  if (input.description !== undefined) {
    patch.description = input.description;
    patch.hasDescription = input.description !== null;
  }
  return patch;
}

/** The card fields an update body touches (for an entity-scoped rollback). */
export function fieldsOfUpdate(input: UpdateCardInput): CardField[] {
  const fields: CardField[] = [];
  if (input.title !== undefined) {
    fields.push('title');
  }
  if (input.dueAt !== undefined) {
    fields.push('dueAt');
  }
  if (input.completed !== undefined) {
    fields.push('completedAt');
  }
  if (input.description !== undefined) {
    fields.push('description', 'hasDescription');
  }
  return fields;
}

/** Copies `fields` back from the snapshot version of the same card. */
export function restoreCardFields<T extends CardLike>(
  card: T,
  snapshot: CardLike,
  fields: readonly CardField[],
): T {
  const patch: CardFieldPatch = {};
  for (const field of fields) {
    (patch as Record<CardField, unknown>)[field] = snapshot[field];
  }
  return patchCardFields(card, patch);
}

export type MembershipField = 'assigneeIds' | 'labelIds';

/** Adds (`present`) or removes `id` from `assigneeIds` / `labelIds`. */
export function setMembership<T extends CardLike>(
  card: T,
  field: MembershipField,
  id: string,
  present: boolean,
): T {
  const ids = card[field];
  if (ids.includes(id) === present) {
    return card;
  }
  return { ...card, [field]: present ? [...ids, id] : ids.filter((item) => item !== id) };
}

/** Undo of a membership toggle: `id` is in the list again exactly when the snapshot had it. */
export function restoreMembership<T extends CardLike>(
  card: T,
  snapshot: CardLike,
  field: MembershipField,
  id: string,
): T {
  return setMembership(card, field, id, snapshot[field].includes(id));
}

/**
 * Server version of a card wins when it is not older than the cached detail (spec 5.6 rule 3).
 * Except its checklist, for the reason given at `replaceCard` in board-cache.ts.
 */
export function mergeServerCard(
  detail: CardDetailDto,
  server: CardDetailDto | CardSummaryDto,
): CardDetailDto {
  if (detail.id !== server.id || server.updatedAt < detail.updatedAt) {
    return detail;
  }
  const { checklist, checklistTotal, checklistDone } = detail;
  return { ...detail, ...server, checklist, checklistTotal, checklistDone };
}
