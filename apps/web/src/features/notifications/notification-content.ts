import {
  INVITABLE_ROLES,
  type NotificationDataByType,
  type NotificationDto,
  type NotificationType,
} from '@taskflow/shared';
import type { Formatters, TranslateFn } from '../../i18n/I18nProvider';

/**
 * The server stores no sentence, only `type` + a display snapshot in `data` (spec 5.7): the text
 * is built here in the current language (US-I18N-01). The snapshot keeps the card / board titles,
 * so a notification about a deleted card still reads well (US-NOTI-01 AC4).
 */

type DataKey<T extends NotificationType> = keyof NotificationDataByType[T] & string;

/** A string field of the snapshot (`''` when missing: `data` is untyped JSON on the wire). */
function field<T extends NotificationType>(
  notification: NotificationDto,
  _type: T,
  key: DataKey<T>,
): string {
  const value = notification.data[key];
  return typeof value === 'string' ? value : '';
}

function roleLabel(t: TranslateFn, value: string): string {
  const role = INVITABLE_ROLES.find((candidate) => candidate === value);
  return role ? t(`member.roles.${role}`) : value;
}

export interface NotificationText {
  /** The sentence ("An assigned you to …"). */
  message: string;
  /** Extra line, e.g. the comment excerpt (plain text, rendered as React text). */
  detail: string | null;
}

export function notificationText(
  notification: NotificationDto,
  t: TranslateFn,
  format: Formatters,
): NotificationText {
  const actor = notification.actor?.name ?? t('notification.someone');
  switch (notification.type) {
    case 'CARD_ASSIGNED':
      return {
        message: t('notification.text.CARD_ASSIGNED', {
          actor,
          card: field(notification, 'CARD_ASSIGNED', 'cardTitle'),
          board: field(notification, 'CARD_ASSIGNED', 'boardTitle'),
        }),
        detail: null,
      };
    case 'COMMENT_ADDED': {
      const excerpt = field(notification, 'COMMENT_ADDED', 'commentExcerpt');
      return {
        message: t('notification.text.COMMENT_ADDED', {
          actor,
          card: field(notification, 'COMMENT_ADDED', 'cardTitle'),
          board: field(notification, 'COMMENT_ADDED', 'boardTitle'),
        }),
        detail: excerpt === '' ? null : excerpt,
      };
    }
    case 'MENTIONED': {
      const excerpt = field(notification, 'MENTIONED', 'commentExcerpt');
      return {
        message: t('notification.text.MENTIONED', {
          actor,
          card: field(notification, 'MENTIONED', 'cardTitle'),
          board: field(notification, 'MENTIONED', 'boardTitle'),
        }),
        detail: excerpt === '' ? null : excerpt,
      };
    }
    case 'WORKSPACE_INVITED': {
      const inviter = field(notification, 'WORKSPACE_INVITED', 'inviterName');
      return {
        message: t('notification.text.WORKSPACE_INVITED', {
          actor: inviter === '' ? actor : inviter,
          workspace: field(notification, 'WORKSPACE_INVITED', 'workspaceName'),
          role: roleLabel(t, field(notification, 'WORKSPACE_INVITED', 'role')),
        }),
        detail: null,
      };
    }
    case 'CARD_DUE_SOON': {
      const dueAt = field(notification, 'CARD_DUE_SOON', 'dueAt');
      const due = dueAt !== '' && !Number.isNaN(Date.parse(dueAt)) ? format.dateTime(dueAt) : '';
      return {
        message: t('notification.text.CARD_DUE_SOON', {
          card: field(notification, 'CARD_DUE_SOON', 'cardTitle'),
          board: field(notification, 'CARD_DUE_SOON', 'boardTitle'),
          due,
        }),
        detail: null,
      };
    }
  }
}

/** Where a click on the notification leads (US-NOTI-01 AC3/AC4). */
export type NotificationTarget =
  | { kind: 'card'; path: string }
  | { kind: 'invitations'; path: '/invitations' }
  /** The card (or its board) was deleted: show "card no longer exists". */
  | { kind: 'gone' };

export function notificationTarget(
  notification: NotificationDto,
  isCardDeleted: (cardId: string) => boolean,
): NotificationTarget {
  if (notification.type === 'WORKSPACE_INVITED') {
    return { kind: 'invitations', path: '/invitations' };
  }
  const { boardId, cardId } = notification;
  if (boardId === null || cardId === null || isCardDeleted(cardId)) {
    return { kind: 'gone' };
  }
  return {
    kind: 'card',
    path: `/b/${encodeURIComponent(boardId)}/c/${encodeURIComponent(cardId)}`,
  };
}
