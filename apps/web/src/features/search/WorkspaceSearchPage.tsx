import {
  DUE_FILTERS,
  type DueFilter,
  LIMITS,
  type SearchCardResultDto,
  type WorkspaceDto,
} from '@taskflow/shared';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useId, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { Input } from '../../components/ui/Input';
import { ErrorState } from '../../components/ui/QueryStates';
import { Select } from '../../components/ui/Select';
import { Spinner } from '../../components/ui/Spinner';
import { useFormat, useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { queryKeys } from '../../lib/query-keys';
import { useCurrentUser } from '../auth/AuthProvider';
import { boardApi } from '../boards/api';
import { withoutDeleted } from '../boards/deleted-entities';
import { CommentIcon } from '../boards/icons';
import { NowProvider, useNow } from '../boards/now-context';
import { CompletedBadge, DueBadge } from '../cards/DueBadge';
import { useWorkspaceBoards, useWorkspaceMembers } from '../workspaces/queries';
import { WorkspaceShell } from '../workspaces/WorkspaceShell';
import { ASSIGNEE_ME } from './board-filter';
import { useCardSearch } from './use-card-search';
import { useDraftText } from './use-draft-text';
import {
  EMPTY_WORKSPACE_SEARCH,
  hasSearchFilters,
  parseWorkspaceSearch,
  searchReadiness,
  searchRequestParams,
  withWorkspaceSearch,
  type WorkspaceSearchParams,
} from './workspace-search';

/** US-SEARCH-02 AC1. */
const SEARCH_DEBOUNCE_MS = 300;

const ANY = '';

/** Search state in the URL (shareable, survives opening a card and coming back). */
function useWorkspaceSearchParams() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q');
  const boardId = params.get('boardId');
  const assigneeId = params.get('assigneeId');
  const labelId = params.get('labelId');
  const due = params.get('due');
  const completed = params.get('completed');
  const search = useMemo(
    () => parseWorkspaceSearch({ q, boardId, assigneeId, labelId, due, completed }),
    [q, boardId, assigneeId, labelId, due, completed],
  );
  const setSearch = useCallback(
    (next: WorkspaceSearchParams) =>
      setParams((current) => withWorkspaceSearch(current, next), { replace: true }),
    [setParams],
  );
  return { search, setSearch };
}

/** Labels of the chosen board (labels are per board): from its cached / fetched board detail. */
function useBoardLabels(boardId: string | null) {
  return useQuery({
    queryKey: queryKeys.board(boardId ?? ''),
    // Same query function as the board page (shared cache entry).
    queryFn: ({ signal }) =>
      boardApi.getBoard(boardId ?? '', signal).then((board) => withoutDeleted(board)),
    enabled: boardId !== null,
    select: (board) => board.labels,
  });
}

function SearchResult({ result }: { result: SearchCardResultDto }) {
  const t = useT();
  const format = useFormat();
  const now = useNow();
  const { card, board, list } = result;
  return (
    <li>
      <Link
        to={`/b/${board.id}/c/${card.id}`}
        className="flex flex-col gap-1.5 rounded-lg border border-slate-200 bg-white p-3 shadow-sm hover:border-slate-300 focus-visible:outline-2 focus-visible:outline-blue-600"
      >
        <span className="text-sm font-medium break-words whitespace-pre-wrap text-slate-900">
          {card.title}
        </span>
        <span className="text-xs break-words text-slate-600">
          {t('search.location', { board: board.title, list: list.title })}
        </span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
          {card.dueAt !== null ? (
            <DueBadge dueAt={card.dueAt} completedAt={card.completedAt} />
          ) : card.completedAt !== null ? (
            <CompletedBadge />
          ) : null}
          {card.commentCount > 0 ? (
            <span className="inline-flex items-center gap-1">
              <CommentIcon width={14} height={14} />
              {format.number(card.commentCount)}
            </span>
          ) : null}
          <span>{t('search.updated', { time: format.relativeTime(card.updatedAt, now) })}</span>
        </span>
      </Link>
    </li>
  );
}

function WorkspaceSearch({ workspace }: { workspace: WorkspaceDto }) {
  const t = useT();
  const user = useCurrentUser();
  const resultsId = useId();
  const { search: urlSearch, setSearch } = useWorkspaceSearchParams();

  const boards = useWorkspaceBoards(workspace.id).data ?? [];
  const members = useWorkspaceMembers(workspace.id).data ?? [];
  const labelsQuery = useBoardLabels(urlSearch.boardId);
  const labels = labelsQuery.data;
  const labelsLoaded = labelsQuery.isSuccess;
  // A label id of another board (edited link, label deleted) is ignored once the labels are known.
  const search = useMemo(
    () =>
      urlSearch.labelId !== null &&
      labelsLoaded &&
      !(labels ?? []).some((label) => label.id === urlSearch.labelId)
        ? { ...urlSearch, labelId: null }
        : urlSearch,
    [urlSearch, labelsLoaded, labels],
  );

  const commitKeyword = useCallback(
    (q: string) => setSearch({ ...search, q }),
    [search, setSearch],
  );
  const [keyword, setKeyword] = useDraftText(search.q, commitKeyword, SEARCH_DEBOUNCE_MS);

  const readiness = searchReadiness(search);
  const requestParams = useMemo(() => searchRequestParams(search), [search]);
  const query = useCardSearch(workspace.id, requestParams, readiness === 'ready');

  // A card updated between two pages can come twice (keyset on `updatedAt`): keep the first.
  const results = useMemo(() => {
    const seen = new Set<string>();
    const unique: SearchCardResultDto[] = [];
    for (const result of (query.data?.pages ?? []).flatMap((page) => page.items)) {
      if (!seen.has(result.card.id)) {
        seen.add(result.card.id);
        unique.push(result);
      }
    }
    return unique;
  }, [query.data]);

  const canClear = search.q !== '' || keyword !== '' || hasSearchFilters(search);

  return (
    <section aria-labelledby={`${resultsId}-title`} className="flex flex-col gap-4">
      <div>
        <h2 id={`${resultsId}-title`} className="text-lg font-semibold text-slate-900">
          {t('search.title')}
        </h2>
        <p className="text-sm text-slate-600">{t('search.description')}</p>
      </div>
      <form
        role="search"
        aria-label={t('search.title')}
        onSubmit={(event) => {
          event.preventDefault();
          commitKeyword(keyword.trim()); // Enter searches at once, without waiting for the debounce
        }}
        className="flex flex-col gap-3"
      >
        <Input
          type="search"
          label={t('search.inputLabel')}
          placeholder={t('search.inputPlaceholder')}
          value={keyword}
          maxLength={LIMITS.searchQueryMax}
          onChange={(event) => setKeyword(event.target.value)}
          autoComplete="off"
          aria-controls={resultsId}
        />
        <fieldset className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <legend className="sr-only">{t('search.filters')}</legend>
          <Select
            label={t('search.board')}
            dense
            value={search.boardId ?? ANY}
            onChange={(event) =>
              setSearch({ ...search, boardId: event.target.value || null, labelId: null })
            }
          >
            <option value={ANY}>{t('search.boardAny')}</option>
            {boards.map((board) => (
              <option key={board.id} value={board.id}>
                {board.title}
              </option>
            ))}
          </Select>
          <Select
            label={t('search.assignee')}
            dense
            value={search.assigneeId ?? ANY}
            onChange={(event) => setSearch({ ...search, assigneeId: event.target.value || null })}
          >
            <option value={ANY}>{t('search.assigneeAny')}</option>
            <option value={ASSIGNEE_ME}>{t('search.assigneeMe')}</option>
            {members
              .filter((member) => member.user.id !== user.id)
              .map((member) => (
                <option key={member.user.id} value={member.user.id}>
                  {member.user.name}
                </option>
              ))}
          </Select>
          <Select
            label={t('search.label')}
            dense
            hint={search.boardId === null ? t('search.labelNeedsBoard') : undefined}
            disabled={search.boardId === null}
            value={search.labelId ?? ANY}
            onChange={(event) => setSearch({ ...search, labelId: event.target.value || null })}
          >
            <option value={ANY}>{t('search.labelAny')}</option>
            {(labels ?? []).map((label) => (
              <option key={label.id} value={label.id}>
                {label.name === '' ? t(`label.colors.${label.color}`) : label.name}
              </option>
            ))}
          </Select>
          <Select
            label={t('search.due')}
            dense
            value={search.due ?? ANY}
            onChange={(event) =>
              setSearch({
                ...search,
                due: (DUE_FILTERS as readonly string[]).includes(event.target.value)
                  ? (event.target.value as DueFilter)
                  : null,
              })
            }
          >
            <option value={ANY}>{t('search.dueAny')}</option>
            {DUE_FILTERS.map((due) => (
              <option key={due} value={due}>
                {t(`filter.dueOptions.${due}`)}
              </option>
            ))}
          </Select>
          <Select
            label={t('search.completed')}
            dense
            value={search.completed === null ? ANY : String(search.completed)}
            onChange={(event) => {
              const { value } = event.target;
              setSearch({ ...search, completed: value === ANY ? null : value === 'true' });
            }}
          >
            <option value={ANY}>{t('filter.completedAny')}</option>
            <option value="false">{t('filter.completedOpen')}</option>
            <option value="true">{t('filter.completedDone')}</option>
          </Select>
        </fieldset>
        {canClear ? (
          <div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setKeyword('');
                setSearch(EMPTY_WORKSPACE_SEARCH);
              }}
            >
              {t('search.clear')}
            </Button>
          </div>
        ) : null}
      </form>

      <section id={resultsId} aria-label={t('search.results')} aria-busy={query.isFetching}>
        {readiness === 'idle' ? (
          <p className="text-sm text-slate-600">{t('search.prompt')}</p>
        ) : readiness === 'too-short' ? (
          <p role="status" className="text-sm text-slate-600">
            {t('search.minChars', { min: LIMITS.searchQueryMin })}
          </p>
        ) : query.isPending ? (
          <div className="flex justify-center py-8">
            <Spinner label={t('search.loading')} />
          </div>
        ) : query.isError && results.length === 0 ? (
          <ErrorState
            error={query.error}
            onRetry={() => void query.refetch()}
            title={t('search.loadError')}
          />
        ) : results.length === 0 ? (
          <EmptyState title={t('search.empty')} description={t('search.emptyHint')} />
        ) : (
          <div className="flex flex-col gap-3">
            <ul
              className={cn(
                'flex flex-col gap-2 transition-opacity',
                query.isPlaceholderData && 'opacity-60',
              )}
            >
              {results.map((result) => (
                <SearchResult key={result.card.id} result={result} />
              ))}
            </ul>
            {query.hasNextPage && !query.isPlaceholderData ? (
              <div className="flex justify-center">
                <Button
                  variant="secondary"
                  size="sm"
                  loading={query.isFetchingNextPage}
                  onClick={() => void query.fetchNextPage()}
                >
                  {t('search.loadMore')}
                </Button>
              </div>
            ) : null}
          </div>
        )}
      </section>
    </section>
  );
}

/**
 * `/w/:workspaceId/search` (US-SEARCH-02): keyword (debounced 300 ms, at least 2 characters) and
 * the filters of `searchCardsQuerySchema`, results with their board and list, 20 per page with
 * "load more"; a result opens `/b/:boardId/c/:cardId`. Inside the workspace header (404 states).
 */
export function WorkspaceSearchPage() {
  return (
    <WorkspaceShell>
      {(workspace) => (
        <NowProvider>
          <WorkspaceSearch key={workspace.id} workspace={workspace} />
        </NowProvider>
      )}
    </WorkspaceShell>
  );
}
