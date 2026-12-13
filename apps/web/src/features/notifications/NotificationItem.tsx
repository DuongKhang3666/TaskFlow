import type { NotificationDto } from '@taskflow/shared';
import { memo } from 'react';
import { Avatar } from '../../components/ui/Avatar';
import { useFormat, useT } from '../../i18n/I18nProvider';
import { cn } from '../../lib/cn';
import { BellIcon } from './icons';
import { notificationText } from './notification-content';

export interface NotificationItemProps {
  notification: NotificationDto;
  /** The card it points to no longer exists (US-NOTI-01 AC4). */
  gone: boolean;
  onOpen: (notification: NotificationDto) => void;
}

/**
 * One row of the bell list: actor avatar, the sentence built from `type + data` in the current
 * language, an optional excerpt (plain React text), relative time and an unread dot.
 */
export const NotificationItem = memo(function NotificationItem({
  notification,
  gone,
  onOpen,
}: NotificationItemProps) {
  const t = useT();
  const format = useFormat();
  const { message, detail } = notificationText(notification, t, format);
  const unread = notification.readAt === null;

  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(notification)}
        className={cn(
          'flex w-full gap-3 rounded-md px-3 py-2 text-left hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600',
          unread && 'bg-blue-50/60',
        )}
      >
        {notification.actor ? (
          <Avatar name={notification.actor.name} src={notification.actor.avatarUrl} size="sm" />
        ) : (
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600">
            <BellIcon />
          </span>
        )}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className={cn('text-sm break-words text-slate-900', unread && 'font-medium')}>
            {message}
          </span>
          {detail !== null ? (
            <span className="line-clamp-2 text-xs break-words whitespace-pre-wrap text-slate-600">
              {detail}
            </span>
          ) : null}
          <span className="flex flex-wrap gap-x-2 text-xs text-slate-600">
            <time dateTime={notification.createdAt} title={format.dateTime(notification.createdAt)}>
              {format.relativeTime(notification.createdAt)}
            </time>
            {gone ? <span>{t('notification.cardGone')}</span> : null}
          </span>
        </span>
        {unread ? (
          <span className="mt-1.5 size-2 shrink-0 rounded-full bg-blue-600">
            <span className="sr-only">{t('notification.unread')}</span>
          </span>
        ) : null}
      </button>
    </li>
  );
});
