import type { NotificationDto, UnreadCountDto } from '@taskflow/shared';
import {
  type QueryClient,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect } from 'react';
import { useSocket } from '../../app/SocketProvider';
import { useToast } from '../../components/ui/Toaster';
import { queryKeys } from '../../lib/query-keys';
import { notificationApi } from './api';
import { startNotificationSync } from './notification-sync';
import {
  bumpUnreadCount,
  findCachedNotification,
  markAllRead,
  NOTIFICATION_LIST_KEYS,
  type NotificationPages,
  replaceNotification,
  setReadAt,
  updateNotificationLists,
} from './notifications-cache';

/** `['notifications', 'unread-count']`: the bell badge (always mounted in the app header). */
export function useUnreadCount() {
  return useQuery({
    queryKey: queryKeys.unreadCount(),
    queryFn: ({ signal }) => notificationApi.unreadCount(signal),
  });
}

/** `['notifications', { unreadOnly }]`, 20 per page with "load more" (US-NOTI-02 AC2). */
export function useNotificationList(unreadOnly: boolean) {
  return useInfiniteQuery({
    queryKey: queryKeys.notifications({ unreadOnly }),
    queryFn: ({ pageParam, signal }) => notificationApi.list(unreadOnly, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

/** Live `notification:created` for this tab; mount it once (the bell does). */
export function useNotificationRealtime(): void {
  const socket = useSocket();
  const queryClient = useQueryClient();
  useEffect(() => startNotificationSync(socket, queryClient), [socket, queryClient]);
}

/**
 * Cancels running REFETCHES (they could overwrite the optimistic value with older data); a first
 * load is left alone, cancelling it would leave its view pending. Resolves to `true` when one was
 * cancelled: the mutation refetches once settled.
 */
async function cancelNotificationRefetches(queryClient: QueryClient): Promise<boolean> {
  const filters = {
    queryKey: queryKeys.notificationsAll(),
    predicate: (query: { state: { data: unknown } }) => query.state.data !== undefined,
  };
  const refetching = queryClient.isFetching(filters) > 0;
  await queryClient.cancelQueries(filters);
  return refetching;
}

function refetchNotifications(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: queryKeys.notificationsAll() });
}

interface MarkReadContext {
  wasUnread: boolean;
  refetchCancelled: boolean;
}

/**
 * PATCH /notifications/:id/read (US-NOTI-01 AC3), optimistic: `readAt` in both lists and the
 * badge goes down at once; a failure puts both back, toasts and refetches.
 */
export function useMarkNotificationRead() {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation<NotificationDto, unknown, NotificationDto, MarkReadContext>({
    mutationFn: (notification) => notificationApi.markRead(notification.id),
    onMutate: async (notification) => {
      const refetchCancelled = await cancelNotificationRefetches(queryClient);
      const cached = findCachedNotification(queryClient, notification.id) ?? notification;
      const wasUnread = cached.readAt === null;
      if (wasUnread) {
        const readAt = new Date().toISOString();
        updateNotificationLists(queryClient, (pages) => setReadAt(pages, notification.id, readAt));
        bumpUnreadCount(queryClient, -1);
      }
      return { wasUnread, refetchCancelled };
    },
    onError: (error, notification, context) => {
      if (context?.wasUnread) {
        updateNotificationLists(queryClient, (pages) => setReadAt(pages, notification.id, null));
        bumpUnreadCount(queryClient, 1);
      }
      toast.apiError(error);
      refetchNotifications(queryClient);
    },
    onSuccess: (server, _notification, context) => {
      updateNotificationLists(queryClient, (pages) => replaceNotification(pages, server));
      if (context.refetchCancelled) {
        refetchNotifications(queryClient);
      }
    },
  });
}

interface MarkAllContext {
  refetchCancelled: boolean;
  lists: ReadonlyArray<readonly [readonly unknown[], NotificationPages | undefined]>;
  count: UnreadCountDto | undefined;
}

/**
 * POST /notifications/read-all (US-NOTI-02 AC1): badge to 0 and every loaded notification read
 * at once. A failure restores the snapshot and refetches; a success refetches the count (a
 * notification may have arrived meanwhile). Other tabs catch up on refetch / focus.
 */
export function useMarkAllNotificationsRead() {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation<unknown, unknown, void, MarkAllContext>({
    mutationFn: () => notificationApi.markAllRead(),
    onMutate: async () => {
      const refetchCancelled = await cancelNotificationRefetches(queryClient);
      const context: MarkAllContext = {
        refetchCancelled,
        lists: NOTIFICATION_LIST_KEYS.map(
          (key) => [key, queryClient.getQueryData<NotificationPages>(key)] as const,
        ),
        count: queryClient.getQueryData<UnreadCountDto>(queryKeys.unreadCount()),
      };
      const readAt = new Date().toISOString();
      updateNotificationLists(queryClient, (pages) => markAllRead(pages, readAt));
      queryClient.setQueryData<UnreadCountDto>(queryKeys.unreadCount(), (current) =>
        current ? { count: 0 } : current,
      );
      return context;
    },
    onError: (error, _vars, context) => {
      for (const [key, pages] of context?.lists ?? []) {
        queryClient.setQueryData(key, pages);
      }
      if (context?.count) {
        queryClient.setQueryData(queryKeys.unreadCount(), context.count);
      }
      toast.apiError(error);
      refetchNotifications(queryClient);
    },
    onSuccess: (_data, _vars, context) => {
      if (context.refetchCancelled) {
        refetchNotifications(queryClient);
      } else {
        void queryClient.invalidateQueries({ queryKey: queryKeys.unreadCount(), exact: true });
      }
    },
  });
}
