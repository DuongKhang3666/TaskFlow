import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../lib/query-keys';
import { isDeleted } from '../boards/deleted-entities';
import { waitForCreated } from '../boards/mutation-chains';
import { commentApi } from './api';

/**
 * `['card', cardId, 'comments']`: the newest 20 comments, then the next pages through
 * `nextCursor` (US-CARD-05 AC2). Kept live by the board realtime sync (`comment:*`) and by the
 * optimistic comment mutations; a board resync of the card refetches it (prefix `['card', id]`).
 */
export function useCommentThread(boardId: string, cardId: string) {
  const queryClient = useQueryClient();
  return useInfiniteQuery({
    queryKey: queryKeys.cardComments(cardId),
    queryFn: async ({ pageParam, signal }) => {
      // A card opened right after its optimistic create (ADR-08): ask once the server has it.
      await waitForCreated([cardId]);
      return commentApi.list(cardId, pageParam, signal);
    },
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    enabled: !isDeleted(cardId),
    // Same rule as the board: a refetch racing an optimistic mutation would flash old values.
    refetchOnWindowFocus: () =>
      queryClient.isMutating({ mutationKey: queryKeys.board(boardId) }) === 0,
  });
}
