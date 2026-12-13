import type { NotificationDto, Paginated, UnreadCountDto } from '@taskflow/shared';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../lib/query-keys';

/**
 * Updates of the notification caches (spec 6.4): `['notifications', { unreadOnly }]`
 * (`InfiniteData<Paginated<NotificationDto>>`, newest first) and `['notifications', 'unread-count']`.
 * The list updates are pure and return the SAME object when nothing changes; the `QueryClient`
 * helpers below apply them to both lists (all / unread).
 */
export type NotificationPages = InfiniteData<Paginated<NotificationDto>, string | null>;

export const NOTIFICATION_LIST_KEYS = [
  queryKeys.notifications({ unreadOnly: false }),
  queryKeys.notifications({ unreadOnly: true }),
] as const;

export function pageItems(pages: Pick<NotificationPages, 'pages'>): NotificationDto[] {
  const seen = new Set<string>();
  const items: NotificationDto[] = [];
  for (const page of pages.pages) {
    for (const item of page.items) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        items.push(item);
      }
    }
  }
  return items;
}

export function findNotification(
  pages: NotificationPages,
  notificationId: string,
): NotificationDto | undefined {
  for (const page of pages.pages) {
    const found = page.items.find((item) => item.id === notificationId);
    if (found) {
      return found;
    }
  }
  return undefined;
}

/** New notification on top of the first page; no-op when it is already there. */
export function prependNotification(
  pages: NotificationPages,
  notification: NotificationDto,
): NotificationPages {
  const [first, ...rest] = pages.pages;
  if (first === undefined || findNotification(pages, notification.id)) {
    return pages;
  }
  return { ...pages, pages: [{ ...first, items: [notification, ...first.items] }, ...rest] };
}

function mapItems(
  pages: NotificationPages,
  update: (item: NotificationDto) => NotificationDto,
): NotificationPages {
  let changed = false;
  const next = pages.pages.map((page) => {
    let pageChanged = false;
    const items = page.items.map((item) => {
      const updated = update(item);
      if (updated !== item) {
        pageChanged = true;
      }
      return updated;
    });
    if (!pageChanged) {
      return page;
    }
    changed = true;
    return { ...page, items };
  });
  return changed ? { ...pages, pages: next } : pages;
}

/** Sets `readAt` of one notification (`null` = unread again, for a rollback). */
export function setReadAt(
  pages: NotificationPages,
  notificationId: string,
  readAt: string | null,
): NotificationPages {
  return mapItems(pages, (item) =>
    item.id === notificationId && item.readAt !== readAt ? { ...item, readAt } : item,
  );
}

/** Server version of one notification. */
export function replaceNotification(
  pages: NotificationPages,
  notification: NotificationDto,
): NotificationPages {
  return mapItems(pages, (item) => (item.id === notification.id ? notification : item));
}

/** "Mark all as read": every loaded unread notification gets `readAt`. */
export function markAllRead(pages: NotificationPages, readAt: string): NotificationPages {
  return mapItems(pages, (item) => (item.readAt === null ? { ...item, readAt } : item));
}

// --- QueryClient helpers --------------------------------------------------------------------------

/** Applies `update` to both cached lists (all / unread), when loaded. */
export function updateNotificationLists(
  queryClient: QueryClient,
  update: (pages: NotificationPages) => NotificationPages,
): void {
  for (const key of NOTIFICATION_LIST_KEYS) {
    queryClient.setQueryData<NotificationPages>(key, (pages) => (pages ? update(pages) : pages));
  }
}

/** The notification as cached in either list. */
export function findCachedNotification(
  queryClient: QueryClient,
  notificationId: string,
): NotificationDto | undefined {
  for (const key of NOTIFICATION_LIST_KEYS) {
    const pages = queryClient.getQueryData<NotificationPages>(key);
    const found = pages ? findNotification(pages, notificationId) : undefined;
    if (found) {
      return found;
    }
  }
  return undefined;
}

/** Adds `delta` to the cached unread count (never below 0); no-op when it is not loaded. */
export function bumpUnreadCount(queryClient: QueryClient, delta: number): void {
  queryClient.setQueryData<UnreadCountDto>(queryKeys.unreadCount(), (current) =>
    current ? { count: Math.max(0, current.count + delta) } : current,
  );
}
