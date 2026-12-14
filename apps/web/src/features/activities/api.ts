import type { ActivityDto, Paginated } from '@taskflow/shared';
import { PAGINATION } from '@taskflow/shared';
import { api } from '../../lib/api-client';

/** REST calls of spec 8.9 (read-only: activities are written by the server from domain events). */
const seg = encodeURIComponent;

/** US-ACT-01 AC4: 20 per page, newest first. */
export const ACTIVITIES_PAGE_SIZE = PAGINATION.defaultLimit;

export const activityApi = {
  listForBoard: (boardId: string, cursor: string | null, signal?: AbortSignal) =>
    api.get<Paginated<ActivityDto>>(`/boards/${seg(boardId)}/activities`, {
      query: { cursor, limit: ACTIVITIES_PAGE_SIZE },
      signal,
    }),
  listForCard: (cardId: string, cursor: string | null, signal?: AbortSignal) =>
    api.get<Paginated<ActivityDto>>(`/cards/${seg(cardId)}/activities`, {
      query: { cursor, limit: ACTIVITIES_PAGE_SIZE },
      signal,
    }),
};
