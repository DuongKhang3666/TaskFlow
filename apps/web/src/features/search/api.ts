import { PAGINATION, type Paginated, type SearchCardResultDto } from '@taskflow/shared';
import { api } from '../../lib/api-client';

const seg = encodeURIComponent;

/** US-SEARCH-02 AC2: 20 results per page. */
export const SEARCH_PAGE_SIZE = PAGINATION.defaultLimit;

/** `GET /workspaces/:workspaceId/search/cards` (spec 8.8), newest `updatedAt` first. */
export const searchApi = {
  searchCards: (
    workspaceId: string,
    params: Readonly<Record<string, string>>,
    cursor: string | null,
    signal?: AbortSignal,
  ) =>
    api.get<Paginated<SearchCardResultDto>>(`/workspaces/${seg(workspaceId)}/search/cards`, {
      query: { ...params, cursor, limit: SEARCH_PAGE_SIZE },
      signal,
    }),
};
