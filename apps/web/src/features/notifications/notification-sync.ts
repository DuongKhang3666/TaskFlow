import type { ServerToClientEvents } from '@taskflow/shared';
import type { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../lib/query-keys';
import type { AppSocket } from '../../lib/socket';
import { markEventSeen } from '../realtime/seen-events';
import {
  bumpUnreadCount,
  NOTIFICATION_LIST_KEYS,
  prependNotification,
  updateNotificationLists,
} from './notifications-cache';

/**
 * `notification:created` on the `user:{userId}` room (spec 9.4, US-NOTI-01 AC1). React-free.
 *
 * - The notification goes on top of the loaded lists (all, and unread: it is always unread) and
 *   the cached unread count goes up by 1, so the bell badge moves without a reload.
 * - A GET of those caches still running may answer without it: that query is refetched instead.
 * - `WORKSPACE_INVITED` also refreshes "my invitations" (spec 6.4).
 * - After every (re)connect, notifications created while we were offline were not delivered:
 *   the loaded notification queries are refetched.
 * Started once per tab (the bell lives in the app header); `eventId`s are deduplicated.
 */
export function startNotificationSync(socket: AppSocket, queryClient: QueryClient): () => void {
  const isFetching = (key: readonly unknown[]) =>
    queryClient.getQueryState(key)?.fetchStatus === 'fetching';

  const onCreated: ServerToClientEvents['notification:created'] = (envelope) => {
    if (!markEventSeen(envelope.eventId)) {
      return;
    }
    const { notification } = envelope.data;
    updateNotificationLists(queryClient, (pages) => prependNotification(pages, notification));
    if (notification.readAt === null) {
      bumpUnreadCount(queryClient, 1);
    }
    for (const key of [...NOTIFICATION_LIST_KEYS, queryKeys.unreadCount()]) {
      if (isFetching(key)) {
        void queryClient.invalidateQueries({ queryKey: key, exact: true });
      }
    }
    if (notification.type === 'WORKSPACE_INVITED') {
      void queryClient.invalidateQueries({ queryKey: queryKeys.myInvitations() });
    }
  };

  const onConnect = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.notificationsAll() });
  };

  socket.on('notification:created', onCreated);
  socket.on('connect', onConnect);
  return () => {
    socket.off('notification:created', onCreated);
    socket.off('connect', onConnect);
  };
}
