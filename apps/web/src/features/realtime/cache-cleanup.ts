import type { BoardDetailDto } from '@taskflow/shared';
import type { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../lib/query-keys';

function isBoardDetail(data: unknown): data is BoardDetailDto {
  return typeof data === 'object' && data !== null && 'board' in data && 'cards' in data;
}

function boardIdOfCardDetail(data: unknown): string | null {
  return typeof data === 'object' &&
    data !== null &&
    'boardId' in data &&
    typeof data.boardId === 'string'
    ? data.boardId
    : null;
}

/** Ids of the cached board details that belong to `workspaceId`. */
export function cachedBoardIdsOfWorkspace(
  queryClient: QueryClient,
  workspaceId: string,
): Set<string> {
  const ids = new Set<string>();
  for (const query of queryClient.getQueryCache().findAll({ queryKey: ['board'] })) {
    const { data } = query.state;
    if (
      query.queryKey.length === 2 &&
      isBoardDetail(data) &&
      data.board.workspaceId === workspaceId
    ) {
      ids.add(data.board.id);
    }
  }
  return ids;
}

/** Card ids of these boards known to the cache: cards of cached board details + card details. */
function cachedCardIdsOfBoards(
  queryClient: QueryClient,
  boardIds: ReadonlySet<string>,
): Set<string> {
  const ids = new Set<string>();
  for (const boardId of boardIds) {
    queryClient
      .getQueryData<BoardDetailDto>(queryKeys.board(boardId))
      ?.cards.forEach((card) => ids.add(card.id));
  }
  for (const query of queryClient.getQueryCache().findAll({ queryKey: ['card'] })) {
    const boardId = boardIdOfCardDetail(query.state.data);
    if (query.queryKey.length === 2 && boardId !== null && boardIds.has(boardId)) {
      ids.add(String(query.queryKey[1]));
    }
  }
  return ids;
}

/**
 * Drops every cached query of these boards: `['card', id]` by prefix (detail, comments,
 * activities) for each of their cards, then `['board', id]` by prefix (detail, activities).
 * Call it after leaving the board's page, otherwise mounted queries refetch (404).
 */
export function removeBoardQueries(queryClient: QueryClient, boardIds: Iterable<string>): void {
  const boards = new Set(boardIds);
  for (const cardId of cachedCardIdsOfBoards(queryClient, boards)) {
    queryClient.removeQueries({ queryKey: queryKeys.card(cardId) });
  }
  for (const boardId of boards) {
    queryClient.removeQueries({ queryKey: queryKeys.board(boardId) });
  }
}
