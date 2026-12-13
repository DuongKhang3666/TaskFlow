import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { queryKeys } from '../../lib/query-keys';
import { searchApi } from './api';

/**
 * `['search', workspaceId, params]` (spec 6.4): cursor pages of 20 with "load more" (AC2). The
 * previous results stay on screen while the next keyword loads (no blank flash while typing).
 */
export function useCardSearch(
  workspaceId: string,
  params: Readonly<Record<string, string>>,
  enabled: boolean,
) {
  return useInfiniteQuery({
    queryKey: queryKeys.search(workspaceId, params),
    queryFn: ({ pageParam, signal }) =>
      searchApi.searchCards(workspaceId, params, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    enabled,
    placeholderData: keepPreviousData,
  });
}
