import {
  type CardSummaryDto,
  DUE_FILTERS,
  type DueFilter,
  LIMITS,
  uuidSchema,
} from '@taskflow/shared';
import type { BoardView } from '../boards/board-view';

/**
 * Client-side board filter (US-SEARCH-01, spec A15). Pure and React-free:
 * - groups: keyword (title, case-insensitive), labels, assignees, due, completed;
 * - AND across groups, OR inside a group; an empty group does not filter;
 * - state lives in the board URL `?q=&labels=&assignees=&due=&completed=` (comma-separated ids).
 */

/** Assignee tokens besides member ids: the signed-in user and "no assignee". */
export const ASSIGNEE_ME = 'me';
export const ASSIGNEE_NONE = 'none';

export interface BoardFilter {
  /** Trimmed keyword ('' = none). */
  q: string;
  labels: readonly string[];
  /** Member ids, `me`, `none`. */
  assignees: readonly string[];
  due: readonly DueFilter[];
  /** `null` = completed and open cards. */
  completed: boolean | null;
}

export const EMPTY_BOARD_FILTER: BoardFilter = {
  q: '',
  labels: [],
  assignees: [],
  due: [],
  completed: null,
};

/** URL query parameters owned by the board filter (everything else in the URL is kept). */
export const BOARD_FILTER_PARAMS = ['q', 'labels', 'assignees', 'due', 'completed'] as const;
export type BoardFilterParam = (typeof BOARD_FILTER_PARAMS)[number];
export type RawBoardFilter = Readonly<Record<BoardFilterParam, string | null>>;

const DAY_MS = 24 * 60 * 60 * 1000;

const isUuid = (value: string) => uuidSchema.safeParse(value).success;
const isDueFilter = (value: string): value is DueFilter =>
  (DUE_FILTERS as readonly string[]).includes(value);

/** `a,b,,a` -> `['a', 'b']` keeping only valid values (order of first appearance). */
function parseList<T extends string>(raw: string | null, valid: (value: string) => value is T): T[];
function parseList(raw: string | null, valid: (value: string) => boolean): string[];
function parseList(raw: string | null, valid: (value: string) => boolean): string[] {
  if (!raw) {
    return [];
  }
  const values = raw
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value !== '' && valid(value));
  return [...new Set(values)];
}

/** Reads the filter from the raw URL values; unknown or malformed values are ignored. */
export function parseBoardFilter(raw: RawBoardFilter): BoardFilter {
  const q = (raw.q ?? '').trim().slice(0, LIMITS.searchQueryMax);
  return {
    q,
    labels: parseList(raw.labels, isUuid),
    assignees: parseList(
      raw.assignees,
      (value) => value === ASSIGNEE_ME || value === ASSIGNEE_NONE || isUuid(value),
    ),
    due: parseList(raw.due, isDueFilter),
    completed: raw.completed === 'true' ? true : raw.completed === 'false' ? false : null,
  };
}

/** Raw URL values of a filter (`null` = parameter absent). */
export function serializeBoardFilter(filter: BoardFilter): RawBoardFilter {
  const list = (values: readonly string[]) => (values.length > 0 ? values.join(',') : null);
  return {
    q: filter.q === '' ? null : filter.q,
    labels: list(filter.labels),
    assignees: list(filter.assignees),
    due: list(filter.due),
    completed: filter.completed === null ? null : String(filter.completed),
  };
}

/**
 * Value key of a filter: two filters with the same groups give the same key, whatever their
 * object identity (e.g. a sanitized copy rebuilt after the board's labels changed).
 */
export function boardFilterKey(filter: BoardFilter): string {
  const raw = serializeBoardFilter(filter);
  return JSON.stringify(BOARD_FILTER_PARAMS.map((name) => raw[name]));
}

/** A copy of `params` with the filter written in (other parameters untouched). */
export function withBoardFilter(params: URLSearchParams, filter: BoardFilter): URLSearchParams {
  const next = new URLSearchParams(params);
  const raw = serializeBoardFilter(filter);
  for (const name of BOARD_FILTER_PARAMS) {
    const value = raw[name];
    if (value === null) {
      next.delete(name);
    } else {
      next.set(name, value);
    }
  }
  return next;
}

export function isBoardFilterActive(filter: BoardFilter): boolean {
  return (
    filter.q !== '' ||
    filter.labels.length > 0 ||
    filter.assignees.length > 0 ||
    filter.due.length > 0 ||
    filter.completed !== null
  );
}

/** Number of active groups (shown on the "clear" control). */
export function activeGroupCount(filter: BoardFilter): number {
  return [
    filter.q !== '',
    filter.labels.length > 0,
    filter.assignees.length > 0,
    filter.due.length > 0,
    filter.completed !== null,
  ].filter(Boolean).length;
}

/**
 * Drops label / member ids the board does not know (deleted label, removed member, link from
 * another board), so a stale URL never filters on something the bar cannot show. Returns the
 * same object when nothing was dropped.
 */
export function sanitizeBoardFilter(
  filter: BoardFilter,
  labelIds: { has: (id: string) => boolean },
  memberIds: { has: (id: string) => boolean },
): BoardFilter {
  const labels = filter.labels.filter((id) => labelIds.has(id));
  const assignees = filter.assignees.filter(
    (id) => id === ASSIGNEE_ME || id === ASSIGNEE_NONE || memberIds.has(id),
  );
  return labels.length === filter.labels.length && assignees.length === filter.assignees.length
    ? filter
    : { ...filter, labels, assignees };
}

/** Spec 8.8 definitions, shared with the search API. */
export function matchesDue(
  card: Pick<CardSummaryDto, 'dueAt' | 'completedAt'>,
  due: DueFilter,
  now: number,
): boolean {
  if (card.dueAt === null) {
    return due === 'none';
  }
  const at = Date.parse(card.dueAt);
  switch (due) {
    case 'overdue':
      return at < now && card.completedAt === null;
    case 'next24h':
      return at >= now && at < now + DAY_MS;
    case 'next7d':
      return at >= now && at < now + 7 * DAY_MS;
    case 'none':
      return false;
  }
}

export interface MatchContext {
  /** Signed-in user (resolves `me`). */
  userId: string;
  /** Clock of the due groups (ms since epoch). */
  now: number;
}

export type CardPredicate = (card: CardSummaryDto) => boolean;

/** Predicate of the filter (AND across groups, OR inside a group). */
export function createCardMatcher(filter: BoardFilter, context: MatchContext): CardPredicate {
  const keyword = filter.q.toLocaleLowerCase();
  const labels = new Set(filter.labels);
  const wantsUnassigned = filter.assignees.includes(ASSIGNEE_NONE);
  const assignees = new Set(
    filter.assignees
      .filter((id) => id !== ASSIGNEE_NONE)
      .map((id) => (id === ASSIGNEE_ME ? context.userId : id)),
  );
  return (card) => {
    if (keyword !== '' && !card.title.toLocaleLowerCase().includes(keyword)) {
      return false;
    }
    if (labels.size > 0 && !card.labelIds.some((id) => labels.has(id))) {
      return false;
    }
    if (
      filter.assignees.length > 0 &&
      !(wantsUnassigned && card.assigneeIds.length === 0) &&
      !card.assigneeIds.some((id) => assignees.has(id))
    ) {
      return false;
    }
    if (filter.due.length > 0 && !filter.due.some((due) => matchesDue(card, due, context.now))) {
      return false;
    }
    if (filter.completed !== null && (card.completedAt !== null) !== filter.completed) {
      return false;
    }
    return true;
  };
}

export interface FilteredCards {
  /** Visible cards per list, in display order. */
  cardsByList: Record<string, CardSummaryDto[]>;
  /** Visible cards on the whole board. */
  matchCount: number;
}

/**
 * Keeps the cards that match, plus `pinnedIds` (cards this user just created while filtering:
 * they must not vanish from under the quick-add input). Lists themselves are never hidden.
 */
export function filterBoardCards(
  view: Pick<BoardView, 'lists' | 'cardsByList'>,
  matches: CardPredicate,
  pinnedIds: ReadonlySet<string> = new Set(),
): FilteredCards {
  const cardsByList: Record<string, CardSummaryDto[]> = {};
  let matchCount = 0;
  for (const list of view.lists) {
    const visible = (view.cardsByList[list.id] ?? []).filter(
      (card) => pinnedIds.has(card.id) || matches(card),
    );
    cardsByList[list.id] = visible;
    matchCount += visible.length;
  }
  return { cardsByList, matchCount };
}
