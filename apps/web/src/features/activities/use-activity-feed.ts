import { useInfiniteQuery } from '@tanstack/react-query';
import { queryKeys } from '../../lib/query-keys';
import { isDeleted } from '../boards/deleted-entities';
import { waitForCreated } from '../boards/mutation-chains';
import { activityApi } from './api';

/**
 * `['board', boardId, 'activities']`: the newest 20 activities of the board, then the next pages
 * through `nextCursor` (US-ACT-01 AC4). Loaded only while the panel is open (`enabled`); kept
 * live by the board realtime sync (`activity:created`), refetched after a reconnect.
 */
export function useBoardActivities(boardId: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: queryKeys.boardActivities(boardId),
    queryFn: ({ pageParam, signal }) => activityApi.listForBoard(boardId, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    enabled,
  });
}

/** `['card', cardId, 'activities']`: the same for one card (`activity:created` with its `cardId`). */
export function useCardActivities(cardId: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: queryKeys.cardActivities(cardId),
    queryFn: async ({ pageParam, signal }) => {
      // A card opened right after its optimistic create (ADR-08): ask once the server has it.
      await waitForCreated([cardId]);
      return activityApi.listForCard(cardId, pageParam, signal);
    },
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    enabled: enabled && !isDeleted(cardId),
  });
}
