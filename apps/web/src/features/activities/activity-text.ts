import {
  type ActivityDataByType,
  type ActivityDto,
  type ActivityType,
  LABEL_COLORS,
  type LabelColor,
} from '@taskflow/shared';
import type { Formatters, TranslateFn } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/messages';

/**
 * The server stores no sentence, only `type` + a display snapshot in `data` (spec 7.2
 * `activities.data`, `ActivityDataByType`, US-ACT-01 AC5): the sentence is built here in the
 * current language. The snapshot keeps titles and names, so the history still reads well after a
 * card, list, label or member is gone (AC4). React-free.
 *
 * `data` is untyped JSON on the wire: every read goes through `field` / `count`, typed by the
 * snapshot shape of the activity type, and a missing or malformed value falls back to a neutral
 * word ("a card", "a list", ...) instead of an empty slot.
 */

/** Placeholders whose value is an entity name (rendered emphasized; `card` may become a link). */
export type ActivityParam =
  'actor' | 'card' | 'list' | 'from' | 'to' | 'assignee' | 'label' | 'file' | 'due' | 'count';

export interface ActivityDescription {
  /** Template with `{param}` placeholders, e.g. `activity.text.CARD_MOVED`. */
  key: MessageKey;
  params: Partial<Record<ActivityParam, string>>;
  /** Color of the label for `CARD_LABEL_*` (shown as a swatch next to its name). */
  labelColor: LabelColor | null;
}

type DataKey<T extends ActivityType> = keyof ActivityDataByType[T] & string;

/** Activity types whose snapshot names a card (`cardTitle`). */
type CardActivityType = {
  [K in ActivityType]: 'cardTitle' extends DataKey<K> ? K : never;
}[ActivityType];

/** A string field of the snapshot of `type` (`''` when missing or not a string). */
function field<T extends ActivityType>(activity: ActivityDto, _type: T, key: DataKey<T>): string {
  const value = activity.data[key];
  return typeof value === 'string' ? value.trim() : '';
}

/** A count of the snapshot of `type` (`null` when missing or not a non-negative integer). */
function count<T extends ActivityType>(
  activity: ActivityDto,
  _type: T,
  key: DataKey<T>,
): number | null {
  const value = activity.data[key];
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

function or(value: string, fallback: string): string {
  return value === '' ? fallback : value;
}

function validDate(value: string): boolean {
  return value !== '' && !Number.isNaN(Date.parse(value));
}

export type ActivityFormatters = Pick<Formatters, 'locale' | 'dateTime' | 'number'>;

export function describeActivity(
  activity: ActivityDto,
  t: TranslateFn,
  format: ActivityFormatters,
): ActivityDescription {
  const actor = activity.actor?.name ?? t('activity.someone');
  const cardOf = (type: CardActivityType) =>
    or(field(activity, type, 'cardTitle'), t('activity.fallback.card'));
  const listFallback = t('activity.fallback.list');
  const describe = (
    key: MessageKey,
    params: Partial<Record<ActivityParam, string>> = {},
    labelColor: LabelColor | null = null,
  ): ActivityDescription => ({ key, params: { actor, ...params }, labelColor });
  /** A sentence about a card: `{card}` is its title from the snapshot. */
  const onCard = (
    type: CardActivityType,
    key: MessageKey,
    params: Partial<Record<ActivityParam, string>> = {},
    labelColor: LabelColor | null = null,
  ) => describe(key, { card: cardOf(type), ...params }, labelColor);

  switch (activity.type) {
    case 'CARD_CREATED': {
      const list = field(activity, 'CARD_CREATED', 'listTitle');
      return list === ''
        ? onCard('CARD_CREATED', 'activity.text.CARD_CREATED')
        : onCard('CARD_CREATED', 'activity.text.CARD_CREATED_IN_LIST', { list });
    }
    case 'CARD_RENAMED':
      return onCard('CARD_RENAMED', 'activity.text.CARD_RENAMED', {
        from: or(field(activity, 'CARD_RENAMED', 'from'), t('activity.fallback.card')),
        to: or(field(activity, 'CARD_RENAMED', 'to'), cardOf('CARD_RENAMED')),
      });
    case 'CARD_MOVED':
      return onCard('CARD_MOVED', 'activity.text.CARD_MOVED', {
        from: or(field(activity, 'CARD_MOVED', 'fromListTitle'), listFallback),
        to: or(field(activity, 'CARD_MOVED', 'toListTitle'), listFallback),
      });
    case 'CARD_DELETED':
      return onCard('CARD_DELETED', 'activity.text.CARD_DELETED');
    case 'CARD_DUE_CHANGED': {
      const to = field(activity, 'CARD_DUE_CHANGED', 'to');
      return validDate(to)
        ? onCard('CARD_DUE_CHANGED', 'activity.text.CARD_DUE_SET', { due: format.dateTime(to) })
        : onCard('CARD_DUE_CHANGED', 'activity.text.CARD_DUE_REMOVED');
    }
    case 'CARD_COMPLETED':
      return onCard('CARD_COMPLETED', 'activity.text.CARD_COMPLETED');
    case 'CARD_REOPENED':
      return onCard('CARD_REOPENED', 'activity.text.CARD_REOPENED');
    case 'CARD_ASSIGNEE_ADDED':
    case 'CARD_ASSIGNEE_REMOVED':
      return onCard(activity.type, `activity.text.${activity.type}`, {
        assignee: or(field(activity, activity.type, 'assigneeName'), t('activity.fallback.member')),
      });
    case 'CARD_LABEL_ADDED':
    case 'CARD_LABEL_REMOVED': {
      const colorValue = field(activity, activity.type, 'labelColor');
      const color = LABEL_COLORS.find((candidate) => candidate === colorValue) ?? null;
      const name = field(activity, activity.type, 'labelName');
      const label =
        name !== ''
          ? name
          : color !== null
            ? t(`label.colors.${color}`)
            : t('activity.fallback.label');
      return onCard(activity.type, `activity.text.${activity.type}`, { label }, color);
    }
    case 'COMMENT_ADDED':
      return onCard('COMMENT_ADDED', 'activity.text.COMMENT_ADDED');
    case 'ATTACHMENT_ADDED':
      return onCard('ATTACHMENT_ADDED', 'activity.text.ATTACHMENT_ADDED', {
        file: or(field(activity, 'ATTACHMENT_ADDED', 'fileName'), t('activity.fallback.file')),
      });
    case 'LIST_CREATED':
      return describe('activity.text.LIST_CREATED', {
        list: or(field(activity, 'LIST_CREATED', 'listTitle'), listFallback),
      });
    case 'LIST_RENAMED':
      return describe('activity.text.LIST_RENAMED', {
        from: or(field(activity, 'LIST_RENAMED', 'from'), listFallback),
        to: or(field(activity, 'LIST_RENAMED', 'to'), listFallback),
      });
    case 'LIST_DELETED': {
      const list = or(field(activity, 'LIST_DELETED', 'listTitle'), listFallback);
      const cards = count(activity, 'LIST_DELETED', 'cardCount');
      if (cards === null || cards === 0) {
        return describe('activity.text.LIST_DELETED', { list });
      }
      const plural = new Intl.PluralRules(format.locale).select(cards);
      return describe(
        plural === 'one'
          ? 'activity.text.LIST_DELETED_WITH_CARDS_ONE'
          : 'activity.text.LIST_DELETED_WITH_CARDS_OTHER',
        { list, count: format.number(cards) },
      );
    }
    case 'BOARD_RENAMED':
      return describe('activity.text.BOARD_RENAMED', {
        from: or(field(activity, 'BOARD_RENAMED', 'from'), t('activity.fallback.board')),
        to: or(field(activity, 'BOARD_RENAMED', 'to'), t('activity.fallback.board')),
      });
    default:
      // A type added on the server after this client was built.
      return describe('activity.text.UNKNOWN');
  }
}

export type TemplatePart = { kind: 'text'; value: string } | { kind: 'param'; name: string };

/**
 * Splits a message template into text and `{param}` parts, so the UI can render entity names as
 * React elements (emphasis, links) without building HTML.
 */
export function splitTemplate(template: string): TemplatePart[] {
  const parts: TemplatePart[] = [];
  const pattern = /\{(\w+)\}/g;
  let last = 0;
  for (const match of template.matchAll(pattern)) {
    const index = match.index;
    if (index > last) {
      parts.push({ kind: 'text', value: template.slice(last, index) });
    }
    parts.push({ kind: 'param', name: match[1] ?? '' });
    last = index + match[0].length;
  }
  if (last < template.length) {
    parts.push({ kind: 'text', value: template.slice(last) });
  }
  return parts;
}

/** Plain sentence (accessible names, tests). */
export function activitySentence(description: ActivityDescription, t: TranslateFn): string {
  return t(description.key, description.params);
}
