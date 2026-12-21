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
import { Skeleton, SkeletonRegion } from '../../components/ui/Skeleton';
import { useToast } from '../../components/ui/Toaster';
import { translateApiError } from '../../i18n/error-messages';
import { useFormat, useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { prefersReducedMotion } from '../../lib/motion';
import { setTitleBadge } from '../../lib/use-document-title';
import { usePresence } from '../../lib/use-presence';
import { isDeleted } from '../boards/deleted-entities';
import { LoadMore } from '../boards/LoadMore';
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

const BELL_SHAKE: Keyframe[] = [0, 14, -12, 6, 0].map((angle) => ({
  transform: `rotate(${angle}deg)`,
}));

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
  const unread = useUnreadCount().data?.count;
  const count = unread ?? 0;
  const { mounted, state } = usePresence(open);
  const iconRef = useRef<HTMLSpanElement>(null);
  const previousUnread = useRef(unread);

  useEffect(() => {
    setTitleBadge(count); // "(3) Sprint 12 · TaskFlow" (US-UI-03)
    return () => setTitleBadge(0);
  }, [count]);

  /** Rings when the number goes up, i.e. a notification just came in; not on the first load. */
  useEffect(() => {
    const before = previousUnread.current;
    previousUnread.current = unread;
    if (before === undefined || unread === undefined || unread <= before) {
      return;
    }
    if (!prefersReducedMotion()) {
      iconRef.current?.animate(BELL_SHAKE, { duration: 280, iterations: 2, easing: 'ease-in-out' });
    }
  }, [unread]);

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
        className="relative inline-flex size-10 items-center justify-center rounded-[10px] text-ink transition-colors hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
      >
        <span ref={iconRef} className="inline-flex origin-top">
          <BellIcon />
        </span>
        {count > 0 ? (
          <span
            aria-hidden="true"
            className="absolute top-0.5 right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-danger px-1 text-[11px] leading-none font-bold text-white"
          >
            {count > BADGE_MAX ? `${format.number(BADGE_MAX)}+` : format.number(count)}
          </span>
        ) : null}
      </button>
      {mounted ? (
        <div
          ref={panelRef}
          data-state={state}
          inert={state === 'closing'}
          id={panelId}
          role="dialog"
          aria-label={t('notification.title')}
          tabIndex={-1}
          onKeyDown={onPanelKeyDown}
          className="motion-pop fixed inset-x-2 top-16 z-40 flex max-h-[min(36rem,calc(100dvh-5rem))] origin-top-right flex-col overflow-hidden rounded-xl border border-line bg-raised shadow-float outline-none sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-[26rem]"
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
      'border-b-3 pt-1 pb-2 text-[15px] focus-visible:rounded focus-visible:outline-2 focus-visible:outline-brand',
      tab === value
        ? 'border-brand font-semibold text-ink'
        : 'border-transparent font-medium text-muted hover:text-ink',
    );

  return (
    <>
      <div className="flex items-center justify-between gap-2 pt-3 pr-2 pb-1 pl-4">
        <h2 className="text-lg font-bold text-ink">{t('notification.title')}</h2>
        <Button
          variant="ghost"
          size="sm"
          className="text-brand-ink"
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
        className="flex gap-5 border-b border-line px-4"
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
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {query.isPending ? (
          <SkeletonRegion
            label={t('notification.loading')}
            className="flex flex-col gap-4 px-3 py-3"
          >
            {['w-11/12', 'w-3/4', 'w-5/6'].map((width) => (
              <div key={width} aria-hidden="true" className="flex gap-3">
                <Skeleton shape="circle" className="size-8 shrink-0" />
                <div className="flex flex-1 flex-col gap-2 pt-1">
                  <Skeleton className={`h-3.5 ${width}`} />
                  <Skeleton className="h-3 w-20" />
                </div>
              </div>
            ))}
          </SkeletonRegion>
        ) : query.isError && items.length === 0 ? (
          <p role="alert" className="flex flex-wrap gap-x-2 px-3 py-4 text-sm text-danger-ink">
            <span>{translateApiError(t, query.error)}</span>
            <button
              type="button"
              onClick={() => void query.refetch()}
              className="font-medium underline focus-visible:outline-2 focus-visible:outline-brand"
            >
              {t('common.retry')}
            </button>
          </p>
        ) : items.length === 0 ? (
          <p className="px-3 py-8 text-center text-[15px] text-muted">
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
        <LoadMore query={query} label={t('notification.loadMore')} className="p-2" />
      </div>
    </>
  );
}
