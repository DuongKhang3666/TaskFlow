import {
  type BoardColor,
  type BoardDetailDto,
  can,
  canWithOwnership,
  uuidSchema,
} from '@taskflow/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { useToast } from '../../components/ui/Toaster';
import { translateApiError } from '../../i18n/error-messages';
import { useT } from '../../i18n/I18nProvider';
import { isApiError } from '../../lib/api-error';
import { createMutationId } from '../../lib/mutation-registry';
import { queryKeys } from '../../lib/query-keys';
import { useDocumentTitle } from '../../lib/use-document-title';
import { BoardActivityPanel } from '../activities/BoardActivityPanel';
import { useCurrentUser } from '../auth/AuthProvider';
import type { BoardJoinState } from '../realtime/board-rooms';
import { BoardViewers } from '../realtime/BoardViewers';
import { useBoardRealtime } from '../realtime/use-board-realtime';
import {
  activeGroupCount,
  type BoardFilter,
  boardFilterKey,
  createCardMatcher,
  filterBoardCards,
  isBoardFilterActive,
  sanitizeBoardFilter,
} from '../search/board-filter';
import { BoardFilterBar } from '../search/BoardFilterBar';
import { useBoardFilter } from '../search/use-board-filter';
import {
  useCreateCard,
  useDeleteCard,
  useMoveCard,
  useUpdateCard,
} from '../cards/use-card-mutations';
import { AddListForm } from './AddListForm';
import { boardApi } from './api';
import { type BoardView, buildBoardView } from './board-view';
import { BoardHeader } from './BoardHeader';
import { BoardSkeleton } from './BoardSkeleton';
import { withoutDeleted } from './deleted-entities';
import { DndBoard } from './dnd/DndBoard';
import { focusAfterCardRemoval } from './focus';
import { NowProvider, useNow } from './now-context';
import { useBoardShortcuts } from './shortcuts';
import { ShortcutsDialog } from './ShortcutsDialog';
import type { BoardActions, BoardLookups, BoardOutletContext, BoardPermissions } from './types';
import {
  useCreateList,
  useDeleteBoard,
  useDeleteList,
  useMoveList,
  useUpdateBoard,
  useUpdateList,
} from './use-board-mutations';

function BoardNotFound() {
  const t = useT();
  return (
    <div className="mx-auto w-full max-w-xl px-6 py-12">
      <EmptyState
        title={t('board.notFound.title')}
        description={t('board.notFound.description')}
        action={
          <Link
            to="/w"
            className="inline-flex h-11 items-center rounded-[10px] bg-brand px-5 text-[15px] font-semibold text-white hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            {t('board.notFound.action')}
          </Link>
        }
      />
    </div>
  );
}

function BoardLoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const t = useT();
  return (
    <div className="mx-auto w-full max-w-xl px-6 py-12">
      <EmptyState
        title={t('board.loadError')}
        description={translateApiError(t, error)}
        action={<Button onClick={onRetry}>{t('common.retry')}</Button>}
      />
    </div>
  );
}

const NO_IDS: ReadonlySet<string> = new Set();

interface BoardCanvasProps {
  data: BoardDetailDto;
  view: BoardView;
  lookups: BoardLookups;
  permissions: BoardPermissions;
  actions: BoardActions;
  filter: BoardFilter;
  /** Cards created by this tab under the current filter: they stay visible. */
  pinnedIds: ReadonlySet<string>;
  onFilterChange: (filter: BoardFilter) => void;
  onFilterClear: () => void;
  filterOpen: boolean;
  filterBarId: string;
  addCardRequest: { listId: string; count: number } | null;
  moveCard: (cardId: string, listId: string, afterCardId: string | null) => void;
  moveList: (listId: string, afterListId: string | null) => void;
  trailing: ReactNode;
  /** The keyword input of the filter bar (the `/` shortcut focuses it). */
  filterInputRef: RefObject<HTMLInputElement | null>;
}

/**
 * Filter bar + lists (inside `NowProvider`: the due groups of the filter use the board clock, so
 * they agree with the due badges). Only the lists whose visible cards changed re-render.
 */
function BoardCanvas({
  data,
  view,
  lookups,
  permissions,
  actions,
  filter,
  pinnedIds,
  onFilterChange,
  onFilterClear,
  filterOpen,
  filterBarId,
  addCardRequest,
  moveCard,
  moveList,
  trailing,
  filterInputRef,
}: BoardCanvasProps) {
  const t = useT();
  const now = useNow();
  const canvasRef = useRef<HTMLElement>(null);
  const active = isBoardFilterActive(filter);
  // The clock only matters to the due groups: other filters do not recompute every minute.
  const clock = filter.due.length > 0 ? now : 0;
  const { userId } = permissions;
  const filtered = useMemo(
    () =>
      active
        ? filterBoardCards(view, createCardMatcher(filter, { userId, now: clock }), pinnedIds)
        : null,
    [active, view, filter, userId, clock, pinnedIds],
  );

  return (
    <>
      <BoardFilterBar
        id={filterBarId}
        expanded={filterOpen}
        filter={filter}
        onChange={onFilterChange}
        onClear={onFilterClear}
        labels={data.labels}
        members={data.members}
        currentUserId={userId}
        matchCount={filtered?.matchCount ?? data.cards.length}
        totalCount={data.cards.length}
        canReorder={permissions.canWriteCard}
        keywordRef={filterInputRef}
      />
      <section
        ref={canvasRef}
        aria-label={t('board.canvasLabel')}
        data-board-canvas=""
        tabIndex={-1}
        className="flex min-h-0 flex-1 items-start gap-5 overflow-x-auto overscroll-x-contain px-4 pt-1 pb-4 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand sm:px-8"
      >
        {view.lists.length === 0 ? (
          <div className="flex w-80 max-w-full shrink-0 flex-col gap-1.5 py-1">
            <p className="text-lg font-bold text-ink">{t('board.empty')}</p>
            <p className="text-[15px] text-muted">
              {permissions.canWriteList ? t('board.emptyHintWriter') : t('board.emptyHintReader')}
            </p>
          </div>
        ) : null}
        <DndBoard
          data={data}
          view={view}
          lookups={lookups}
          permissions={permissions}
          actions={actions}
          moveCard={moveCard}
          moveList={moveList}
          visibleCards={filtered?.cardsByList ?? null}
          rootRef={canvasRef}
          addCardRequest={addCardRequest}
          trailing={trailing}
        />
      </section>
    </>
  );
}

/** The loaded board: header + lists canvas. All mutations are optimistic (spec 5.5). */
function BoardScreen({
  boardId,
  data,
  joinState,
}: {
  boardId: string;
  data: BoardDetailDto;
  joinState: BoardJoinState;
}) {
  const t = useT();
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useCurrentUser();
  const { search } = useLocation();

  const { myRole } = data;
  const boardCreatorId = data.board.createdById;
  const permissions = useMemo<BoardPermissions>(
    () => ({
      role: myRole,
      userId: user.id,
      canUpdateBoard: canWithOwnership(myRole, 'board:update', boardCreatorId === user.id),
      canDeleteBoard: can(myRole, 'board:delete'),
      canWriteList: can(myRole, 'list:write'),
      canDeleteList: can(myRole, 'list:delete'),
      canWriteCard: can(myRole, 'card:write'),
      canWriteLabel: can(myRole, 'label:write'),
      canDeleteLabel: can(myRole, 'label:delete'),
    }),
    [myRole, boardCreatorId, user.id],
  );

  const { labels, members } = data;
  const lookups = useMemo<BoardLookups>(
    () => ({
      labels: new Map(labels.map((label) => [label.id, label])),
      members: new Map(members.map((member) => [member.userId, member])),
    }),
    [labels, members],
  );
  const view = useMemo(() => buildBoardView(data), [data]);

  // Board filter (US-SEARCH-01) from the URL, without ids this board does not know.
  const { filter: urlFilter, setFilter, clearFilter } = useBoardFilter();
  const filter = useMemo(
    () => sanitizeBoardFilter(urlFilter, lookups.labels, lookups.members),
    [urlFilter, lookups],
  );
  // Cards created under the current filter stay visible; a new filter starts from scratch. The
  // filter is compared by value: sanitizing a URL with an unknown id builds a new object whenever
  // the labels / members change, which must not unpin anything.
  const filterKey = boardFilterKey(filter);
  const [pinned, setPinned] = useState({
    filterKey,
    active: isBoardFilterActive(filter),
    ids: NO_IDS,
  });
  let pinnedIds = pinned.ids;
  if (pinned.filterKey !== filterKey) {
    pinnedIds = NO_IDS;
    setPinned({ filterKey, active: isBoardFilterActive(filter), ids: NO_IDS });
  }

  const { mutate: updateBoard } = useUpdateBoard(boardId);
  const { mutateAsync: deleteBoard } = useDeleteBoard(boardId);
  const { mutate: createList } = useCreateList(boardId);
  const { mutate: updateList } = useUpdateList(boardId);
  const { mutate: moveList } = useMoveList(boardId);
  const { mutate: deleteList } = useDeleteList(boardId);
  const { mutate: createCard } = useCreateCard(boardId);
  const { mutate: updateCard } = useUpdateCard(boardId);
  const { mutate: moveCard } = useMoveCard(boardId);
  const { mutate: deleteCard } = useDeleteCard(boardId);

  const [deletingCardId, setDeletingCardId] = useState<string | null>(null);
  const deletingCard = deletingCardId === null ? undefined : view.cardById.get(deletingCardId);

  const userId = user.id;
  const actions = useMemo<BoardActions>(
    () => ({
      updateList: (listId, input) => updateList({ mutationId: createMutationId(), listId, input }),
      deleteList: (listId) => deleteList({ mutationId: createMutationId(), listId }),
      createCard: (listId, title, onFailed) => {
        const id = crypto.randomUUID();
        setPinned((current) =>
          current.active ? { ...current, ids: new Set(current.ids).add(id) } : current,
        );
        createCard({
          mutationId: createMutationId(),
          id,
          listId,
          title,
          createdById: userId,
          onFailed,
        });
      },
      renameCard: (cardId, title) =>
        updateCard({
          mutationId: createMutationId(),
          cardId,
          input: { title },
          requestedAt: new Date().toISOString(),
        }),
      askDeleteCard: setDeletingCardId,
      openCard: (cardId) =>
        void navigate({
          pathname: `/b/${boardId}/c/${cardId}`,
          search: window.location.search,
        }),
    }),
    [updateList, deleteList, createCard, updateCard, userId, navigate, boardId],
  );

  const outletContext = useMemo<BoardOutletContext>(
    () => ({ boardId, data, lookups, permissions, search }),
    [boardId, data, lookups, permissions, search],
  );

  const onMoveCard = useCallback(
    (cardId: string, listId: string, afterCardId: string | null) =>
      moveCard({ mutationId: createMutationId(), cardId, listId, afterCardId }),
    [moveCard],
  );
  const onMoveList = useCallback(
    (listId: string, afterListId: string | null) =>
      moveList({ mutationId: createMutationId(), listId, afterListId }),
    [moveList],
  );
  const onCreateList = useCallback(
    (title: string) =>
      createList({ mutationId: createMutationId(), id: crypto.randomUUID(), title }),
    [createList],
  );

  // Activity side panel (US-ACT-01): focus goes back to its toggle when it closes.
  const [activityOpen, setActivityOpen] = useState(false);
  const activityPanelId = useId();
  const activityToggleRef = useRef<HTMLButtonElement>(null);
  const closeActivity = useCallback(() => {
    setActivityOpen(false);
    activityToggleRef.current?.focus();
  }, []);

  // A shared link with a filter in it shows the controls that explain the missing cards.
  const activeFilters = activeGroupCount(filter);
  const [filterOpen, setFilterOpen] = useState(activeFilters > 0);
  const filterBarId = useId();
  const filterInputRef = useRef<HTMLInputElement>(null);
  const openFilter = () => {
    flushSync(() => setFilterOpen(true)); // the input must exist before it can take the focus
    filterInputRef.current?.focus();
  };

  const [addCardRequest, setAddCardRequest] = useState<{ listId: string; count: number } | null>(
    null,
  );
  const canAddCard = permissions.canWriteCard && view.lists.length > 0;
  /** Into the list that has the focus, else into the first one. */
  const addCard = () => {
    const focused = document.activeElement?.closest<HTMLElement>('[data-list-id]')?.dataset.listId;
    const listId = view.lists.find((list) => list.id === focused)?.id ?? view.lists[0]?.id;
    if (canAddCard && listId !== undefined) {
      setAddCardRequest((current) => ({ listId, count: (current?.count ?? 0) + 1 }));
    }
  };
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  useBoardShortcuts({ focusFilter: openFilter, addCard, showHelp: () => setShortcutsOpen(true) });

  const { board } = data;
  useDocumentTitle(board.title);
  const onDeleteBoard = async () => {
    try {
      await deleteBoard();
    } catch (error) {
      toast.apiError(error);
      throw error; // keeps the confirm dialog open
    }
    toast.success('board.deleted', { title: board.title });
    // Navigate first: dropping the query while this page is still mounted would refetch it (404).
    await navigate(`/w/${board.workspaceId}`, { replace: true });
    queryClient.removeQueries({ queryKey: queryKeys.board(boardId), exact: true });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <BoardHeader
        board={board}
        permissions={permissions}
        joinState={joinState}
        viewers={
          <BoardViewers boardId={boardId} members={lookups.members} currentUserId={userId} />
        }
        onRename={(title) => updateBoard({ mutationId: createMutationId(), input: { title } })}
        onChangeColor={(color: BoardColor) =>
          updateBoard({ mutationId: createMutationId(), input: { color } })
        }
        onDelete={onDeleteBoard}
        activityOpen={activityOpen}
        activityPanelId={activityPanelId}
        onToggleActivity={() => (activityOpen ? closeActivity() : setActivityOpen(true))}
        activityToggleRef={activityToggleRef}
        filterOpen={filterOpen}
        filterBarId={filterBarId}
        activeFilters={activeFilters}
        onToggleFilter={() => (filterOpen ? setFilterOpen(false) : openFilter())}
        onShowShortcuts={() => setShortcutsOpen(true)}
        onAddCard={canAddCard ? addCard : null}
      />
      {/* One clock for the due badges, due filters and activity times of the board and modal. */}
      <NowProvider>
        <div className="relative flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col">
            <BoardCanvas
              data={data}
              view={view}
              lookups={lookups}
              permissions={permissions}
              actions={actions}
              filter={filter}
              pinnedIds={pinnedIds}
              onFilterChange={setFilter}
              onFilterClear={clearFilter}
              filterOpen={filterOpen}
              filterBarId={filterBarId}
              addCardRequest={addCardRequest}
              moveCard={onMoveCard}
              moveList={onMoveList}
              trailing={permissions.canWriteList ? <AddListForm onCreate={onCreateList} /> : null}
              filterInputRef={filterInputRef}
            />
          </div>
          {activityOpen ? (
            <BoardActivityPanel
              id={activityPanelId}
              boardId={boardId}
              cards={data.cards}
              search={search}
              onClose={closeActivity}
            />
          ) : null}
        </div>
        {/* `/b/:boardId/c/:cardId`: the lazy-loaded card modal (WP 2.2). */}
        <Outlet context={outletContext} />
      </NowProvider>
      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <ConfirmDialog
        open={deletingCard !== undefined}
        onClose={() => setDeletingCardId(null)}
        onConfirm={() => {
          if (deletingCard) {
            focusAfterCardRemoval(deletingCard.id);
            deleteCard({ mutationId: createMutationId(), cardId: deletingCard.id });
          }
          setDeletingCardId(null);
        }}
        title={t('card.deleteTitle', { title: deletingCard?.title ?? '' })}
        message={t('card.deleteMessage')}
        confirmLabel={t('card.deleteConfirm')}
      />
    </div>
  );
}

/**
 * `/b/:boardId` (lazy-loaded with dnd-kit): `GET /boards/:boardId`, skeleton, 404 state, live
 * updates. The GET waits for the first `board:join` ack (one socket round trip) so no event can
 * fall between the two; offline or a failing join does not block it (the board is refetched
 * once joined).
 */
export function BoardPage() {
  const { boardId = '' } = useParams();
  const queryClient = useQueryClient();
  const valid = uuidSchema.safeParse(boardId).success;
  const joinState = useBoardRealtime(valid ? boardId : null);
  const query = useQuery({
    queryKey: queryKeys.board(boardId),
    // A GET that read the database just before a delete event must not bring the entity back.
    queryFn: ({ signal }) =>
      boardApi.getBoard(boardId, signal).then((board) => withoutDeleted(board)),
    enabled: valid && joinState !== 'joining' && joinState !== 'not-found',
    // A refetch racing an optimistic mutation could briefly show the old order: wait for it.
    refetchOnWindowFocus: () =>
      queryClient.isMutating({ mutationKey: queryKeys.board(boardId) }) === 0,
  });

  const notFound =
    !valid || joinState === 'not-found' || (isApiError(query.error) && query.error.status === 404);

  return (
    <div className="flex h-[calc(100dvh-3.5rem)] min-h-0 flex-col">
      {notFound ? (
        <BoardNotFound />
      ) : query.data ? (
        <BoardScreen key={boardId} boardId={boardId} data={query.data} joinState={joinState} />
      ) : query.isError ? (
        <BoardLoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <BoardSkeleton />
      )}
    </div>
  );
}
