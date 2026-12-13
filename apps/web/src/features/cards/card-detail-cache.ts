import type { CardDetailDto } from '@taskflow/shared';
import type { QueryClient } from '@tanstack/react-query';
import { setMembership } from './card-fields';

/** Cached `['card', cardId]` details (not their comments/activities sub-keys) of one board. */
function cardDetailQueries(queryClient: QueryClient, boardId: string) {
  return queryClient
    .getQueryCache()
    .findAll({ queryKey: ['card'] })
    .filter((query) => {
      const data = query.state.data as Partial<CardDetailDto> | undefined;
      return query.queryKey.length === 2 && data?.boardId === boardId && 'attachments' in data;
    });
}

/**
 * Strips a deleted label from every cached card detail of the board (open card modal), after our
 * own label delete succeeded or a `label:deleted` event arrived. React-free.
 */
export function stripLabelFromCardDetails(
  queryClient: QueryClient,
  boardId: string,
  labelId: string,
): void {
  for (const query of cardDetailQueries(queryClient, boardId)) {
    const detail = query.state.data as CardDetailDto;
    if (detail.labelIds.includes(labelId)) {
      queryClient.setQueryData<CardDetailDto>(query.queryKey, (current) =>
        current ? setMembership(current, 'labelIds', labelId, false) : current,
      );
    }
  }
}
