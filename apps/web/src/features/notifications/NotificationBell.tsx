import type { NotificationDto } from '@taskflow/shared';
import {
  type FocusEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNavigate } from 'react-router';
import { Button } from '../../components/ui/Button';
import { Spinner } from '../../components/ui/Spinner';
import { useToast } from '../../components/ui/Toaster';
import { translateApiError } from '../../i18n/error-messages';
import { useFormat, useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { isDeleted } from '../boards/deleted-entities';
import { BellIcon } from './icons';
import { notificationTarget } from './notification-content';
import { NotificationItem } from './NotificationItem';
import { pageItems } from './notifications-cache';
import {
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotificationList,
  useNotificationRealtime,
  useUnreadCount,
} from './use-notifications';

type Tab = 'all' | 'unread';

const BADGE_MAX = 99;

/** Deleted while this tab was open (tombstone of the board realtime sync). */
const isCardDeleted = (cardId: string) => isDeleted(cardId);

/**
 * Bell of the app header (US-NOTI-01/02): unread badge (`['notifications', 'unread-count']`,
 * live through `notification:created`), and a panel with the "All" / "Unread" lists (20 per
 * page, "load more"), "mark all as read", and a click that marks one read and opens its card or
 * the invitations page. Esc / click outside close the panel and focus goes back to the bell;
 * moving the focus out of it (Tab) closes it too.
 */
export function NotificationBell() {
  useNotificationRealtime();
  const t = useT();
  const format = useFormat();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const count = useUnreadCount().data?.count ?? 0;

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) {
      buttonRef.current?.focus();
    }
  }, []);
  const closeForNavigation = useCallback(() => close(false), [close]);

  useEffect(() => {
    if (!open) {
      return;
    }
    panelRef.current?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  /**
   * Focus moved to something outside the bell and its panel (e.g. Tab past the last item). A
   * `null` target (window switch, click on a non-focusable spot) is left to the outside-click rule.
   */
  const onRootBlur = (event: FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget;
    if (open && next instanceof Node && !event.currentTarget.contains(next)) {
      setOpen(false);
    }
  };

  const onPanelKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    }
  };

  const label =
    count > 0
      ? t('notification.bellUnread', { count: format.number(count) })
      : t('notification.bell');

  return (
    <div ref={rootRef} className="relative" onBlur={onRootBlur}>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((value) => !value)}
        className="relative inline-flex size-9 items-center justify-center rounded-md text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600"
      >
        <BellIcon />
        {count > 0 ? (
          <span
            aria-hidden="true"
            className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] leading-none font-semibold text-white"
          >
            {count > BADGE_MAX ? `${format.number(BADGE_MAX)}+` : format.number(count)}
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label={t('notification.title')}
          tabIndex={-1}
          onKeyDown={onPanelKeyDown}
          className="fixed inset-x-2 top-14 z-40 flex max-h-[min(36rem,calc(100vh-4.5rem))] flex-col rounded-lg border border-slate-200 bg-white shadow-lg outline-none sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-96"
        >
          <NotificationPanel unreadCount={count} onNavigate={closeForNavigation} />
        </div>
      ) : null}
    </div>
  );
}

function NotificationPanel({
  unreadCount,
  onNavigate,
}: {
  unreadCount: number;
  /** Closes the panel before leaving the page. */
  onNavigate: () => void;
}) {
  const t = useT();
  const navigate = useNavigate();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('all');
  const query = useNotificationList(tab === 'unread');
  const { mutate: markRead } = useMarkNotificationRead();
  const { mutate: markAllRead, isPending: markingAll } = useMarkAllNotificationsRead();
  // "Unread": an item marked read here (one or all) leaves the list at once; a failed request
  // sets `readAt` back to `null`, which brings it back in place.
  const items = useMemo(() => {
    const all = query.data ? pageItems(query.data) : [];
    return tab === 'unread' ? all.filter((notification) => notification.readAt === null) : all;
  }, [query.data, tab]);

  const onOpen = useCallback(
    (notification: NotificationDto) => {
      if (notification.readAt === null) {
        markRead(notification);
      }
      const target = notificationTarget(notification, isCardDeleted);
      if (target.kind === 'gone') {
        toast.info('notification.cardGoneToast');
        return;
      }
      onNavigate();
      void navigate(target.path);
    },
    [markRead, navigate, onNavigate, toast],
  );

  const tabClass = (value: Tab) =>
    cn(
      'rounded-md px-3 py-1.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-blue-600',
      tab === value ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100',
    );

  return (
    <>
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-2">
        <h2 className="text-sm font-semibold text-slate-900">{t('notification.title')}</h2>
        <Button
          variant="ghost"
          size="sm"
          disabled={unreadCount === 0}
          loading={markingAll}
          onClick={() => markAllRead()}
        >
          {t('notification.markAllRead')}
        </Button>
      </div>
      <div
        role="group"
        aria-label={t('notification.tabs')}
        className="flex gap-1 border-b border-slate-200 px-3 py-2"
      >
        {(['all', 'unread'] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={tab === value}
            onClick={() => setTab(value)}
            className={tabClass(value)}
          >
            {value === 'all' ? t('notification.tabAll') : t('notification.tabUnread')}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-1">
        {query.isPending ? (
          <div className="flex justify-center py-6">
            <Spinner label={t('notification.loading')} />
          </div>
        ) : query.isError && items.length === 0 ? (
          <p role="alert" className="flex flex-wrap gap-x-2 px-3 py-4 text-sm text-red-700">
            <span>{translateApiError(t, query.error)}</span>
            <button
              type="button"
              onClick={() => void query.refetch()}
              className="font-medium underline focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              {t('common.retry')}
            </button>
          </p>
        ) : items.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-slate-600">
            {tab === 'unread' ? t('notification.emptyUnread') : t('notification.empty')}
          </p>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {items.map((notification) => (
              <NotificationItem
                key={notification.id}
                notification={notification}
                gone={notificationTarget(notification, isCardDeleted).kind === 'gone'}
                onOpen={onOpen}
              />
            ))}
          </ul>
        )}
        {query.hasNextPage ? (
          <div className="flex justify-center p-2">
            <Button
              variant="secondary"
              size="sm"
              loading={query.isFetchingNextPage}
              onClick={() => void query.fetchNextPage()}
            >
              {t('notification.loadMore')}
            </Button>
          </div>
        ) : null}
      </div>
    </>
  );
}
