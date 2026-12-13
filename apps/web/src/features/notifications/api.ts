import type { NotificationDto, Paginated, ReadAllResponse, UnreadCountDto } from '@taskflow/shared';
import { PAGINATION } from '@taskflow/shared';
import { api } from '../../lib/api-client';

/** REST calls of spec 8.8 (notifications of the signed-in user). */
const seg = encodeURIComponent;

/** US-NOTI-02 AC2: 20 per page. */
export const NOTIFICATIONS_PAGE_SIZE = PAGINATION.defaultLimit;

export const notificationApi = {
  list: (unreadOnly: boolean, cursor: string | null, signal?: AbortSignal) =>
    api.get<Paginated<NotificationDto>>('/notifications', {
      query: { cursor, limit: NOTIFICATIONS_PAGE_SIZE, unreadOnly },
      signal,
    }),
  unreadCount: (signal?: AbortSignal) =>
    api.get<UnreadCountDto>('/notifications/unread-count', { signal }),
  markRead: (notificationId: string) =>
    api.patch<NotificationDto>(`/notifications/${seg(notificationId)}/read`),
  markAllRead: () => api.post<ReadAllResponse>('/notifications/read-all'),
};
