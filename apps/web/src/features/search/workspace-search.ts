import { DUE_FILTERS, type DueFilter, LIMITS, uuidSchema } from '@taskflow/shared';
import { ASSIGNEE_ME } from './board-filter';

/**
 * Parameters of the workspace search page (US-SEARCH-02), kept in its URL under the names of
 * `GET /workspaces/:workspaceId/search/cards` (`searchCardsQuerySchema`). Pure and React-free.
 */
export interface WorkspaceSearchParams {
  /** Trimmed keyword ('' = none). */
  q: string;
  boardId: string | null;
  /** A member id or `me`. */
  assigneeId: string | null;
  /** Only meaningful with a `boardId` (labels belong to one board). */
  labelId: string | null;
  due: DueFilter | null;
  completed: boolean | null;
}

export const WORKSPACE_SEARCH_PARAMS = [
  'q',
  'boardId',
  'assigneeId',
  'labelId',
  'due',
  'completed',
] as const;
export type WorkspaceSearchParam = (typeof WORKSPACE_SEARCH_PARAMS)[number];
export type RawWorkspaceSearch = Readonly<Record<WorkspaceSearchParam, string | null>>;

export const EMPTY_WORKSPACE_SEARCH: WorkspaceSearchParams = {
  q: '',
  boardId: null,
  assigneeId: null,
  labelId: null,
  due: null,
  completed: null,
};

const uuidOrNull = (value: string | null) =>
  value !== null && uuidSchema.safeParse(value).success ? value : null;

export function parseWorkspaceSearch(raw: RawWorkspaceSearch): WorkspaceSearchParams {
  const boardId = uuidOrNull(raw.boardId);
  return {
    q: (raw.q ?? '').trim().slice(0, LIMITS.searchQueryMax),
    boardId,
    assigneeId: raw.assigneeId === ASSIGNEE_ME ? ASSIGNEE_ME : uuidOrNull(raw.assigneeId),
    labelId: boardId === null ? null : uuidOrNull(raw.labelId),
    due: (DUE_FILTERS as readonly (string | null)[]).includes(raw.due)
      ? (raw.due as DueFilter)
      : null,
    completed: raw.completed === 'true' ? true : raw.completed === 'false' ? false : null,
  };
}

/** A copy of `params` with the search written in (absent = default). */
export function withWorkspaceSearch(
  params: URLSearchParams,
  search: WorkspaceSearchParams,
): URLSearchParams {
  const next = new URLSearchParams(params);
  const values: Record<WorkspaceSearchParam, string | null> = {
    q: search.q === '' ? null : search.q,
    boardId: search.boardId,
    assigneeId: search.assigneeId,
    labelId: search.boardId === null ? null : search.labelId,
    due: search.due,
    completed: search.completed === null ? null : String(search.completed),
  };
  for (const name of WORKSPACE_SEARCH_PARAMS) {
    const value = values[name];
    if (value === null) {
      next.delete(name);
    } else {
      next.set(name, value);
    }
  }
  return next;
}

export function hasSearchFilters(search: WorkspaceSearchParams): boolean {
  return (
    search.boardId !== null ||
    search.assigneeId !== null ||
    search.labelId !== null ||
    search.due !== null ||
    search.completed !== null
  );
}

export type SearchReadiness = 'ready' | 'too-short' | 'idle';

/**
 * When to call the API: a keyword of at least 2 characters (AC1), or no keyword but at least one
 * filter. One character never searches; nothing at all shows the prompt.
 */
export function searchReadiness(search: WorkspaceSearchParams): SearchReadiness {
  if (search.q.length >= LIMITS.searchQueryMin) {
    return 'ready';
  }
  if (search.q.length > 0) {
    return 'too-short';
  }
  return hasSearchFilters(search) ? 'ready' : 'idle';
}

/**
 * Query string of the API call (and of the `['search', workspaceId, params]` key): only the set
 * values, as strings. Cursor and limit are added per page.
 */
export function searchRequestParams(search: WorkspaceSearchParams): Record<string, string> {
  const params: Record<string, string> = {};
  if (search.q !== '') params.q = search.q;
  if (search.boardId !== null) params.boardId = search.boardId;
  if (search.assigneeId !== null) params.assigneeId = search.assigneeId;
  if (search.boardId !== null && search.labelId !== null) params.labelId = search.labelId;
  if (search.due !== null) params.due = search.due;
  if (search.completed !== null) params.completed = String(search.completed);
  return params;
}
