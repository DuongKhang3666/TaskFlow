import { type ActivityDto, LABEL_COLORS, type LabelColor } from '@taskflow/shared';
import type { Formatters, TranslateFn } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/messages';

/**
 * The server stores no sentence, only `type` + a display snapshot in `data` (spec 7.2
 * `activities.data`, US-ACT-01 AC5): the sentence is built here in the current language. The
 * snapshot keeps titles and names, so the history still reads well after a card, list, label or
 * member is gone (AC4). React-free.
 *
 * Snapshot keys read (spec 7.2): `cardTitle`, `listTitle`, `fromListTitle`, `toListTitle`,
 * `from`, `to`, `assigneeName`, `labelName`, `labelColor`, `fileName`. A missing value falls back
 * to a neutral word ("a card", "a list", ...) instead of an empty slot.
 */

/** Placeholders whose value is an entity name (rendered emphasized; `card` may become a link). */
export type ActivityParam =
  'actor' | 'card' | 'list' | 'from' | 'to' | 'assignee' | 'label' | 'file' | 'due';

export interface ActivityDescription {
  /** Template with `{param}` placeholders, e.g. `activity.text.CARD_MOVED`. */
  key: MessageKey;
  params: Partial<Record<ActivityParam, string>>;
  /** Color of the label for `CARD_LABEL_*` (shown as a swatch next to its name). */
  labelColor: LabelColor | null;
}

/** A string field of the snapshot (`''` when missing: `data` is untyped JSON on the wire). */
function field(activity: ActivityDto, key: string): string {
  const value = activity.data[key];
  return typeof value === 'string' ? value.trim() : '';
}

function or(value: string, fallback: string): string {
  return value === '' ? fallback : value;
}

function labelColorOf(activity: ActivityDto): LabelColor | null {
  const value = field(activity, 'labelColor');
  return LABEL_COLORS.find((color) => color === value) ?? null;
}

function validDate(value: string): boolean {
  return value !== '' && !Number.isNaN(Date.parse(value));
}

export function describeActivity(
  activity: ActivityDto,
  t: TranslateFn,
  format: Pick<Formatters, 'dateTime'>,
): ActivityDescription {
  const actor = activity.actor?.name ?? t('activity.someone');
  const card = or(field(activity, 'cardTitle'), t('activity.fallback.card'));
  const describe = (
    key: MessageKey,
    params: Partial<Record<ActivityParam, string>> = {},
    labelColor: LabelColor | null = null,
  ): ActivityDescription => ({ key, params: { actor, card, ...params }, labelColor });

  switch (activity.type) {
    case 'CARD_CREATED': {
      const list = field(activity, 'listTitle');
      return list === ''
        ? describe('activity.text.CARD_CREATED')
        : describe('activity.text.CARD_CREATED_IN_LIST', { list });
    }
    case 'CARD_RENAMED':
      return describe('activity.text.CARD_RENAMED', {
        from: or(field(activity, 'from'), t('activity.fallback.card')),
        to: or(field(activity, 'to'), card),
      });
    case 'CARD_MOVED':
      return describe('activity.text.CARD_MOVED', {
        from: or(field(activity, 'fromListTitle'), t('activity.fallback.list')),
        to: or(field(activity, 'toListTitle'), t('activity.fallback.list')),
      });
    case 'CARD_DELETED':
      return describe('activity.text.CARD_DELETED');
    case 'CARD_DUE_CHANGED': {
      const to = field(activity, 'to');
      return validDate(to)
        ? describe('activity.text.CARD_DUE_SET', { due: format.dateTime(to) })
        : describe('activity.text.CARD_DUE_REMOVED');
    }
    case 'CARD_COMPLETED':
      return describe('activity.text.CARD_COMPLETED');
    case 'CARD_REOPENED':
      return describe('activity.text.CARD_REOPENED');
    case 'CARD_ASSIGNEE_ADDED':
      return describe('activity.text.CARD_ASSIGNEE_ADDED', {
        assignee: or(field(activity, 'assigneeName'), t('activity.fallback.member')),
      });
    case 'CARD_ASSIGNEE_REMOVED':
      return describe('activity.text.CARD_ASSIGNEE_REMOVED', {
        assignee: or(field(activity, 'assigneeName'), t('activity.fallback.member')),
      });
    case 'CARD_LABEL_ADDED':
    case 'CARD_LABEL_REMOVED': {
      const color = labelColorOf(activity);
      const name = field(activity, 'labelName');
      const label =
        name !== ''
          ? name
          : color !== null
            ? t(`label.colors.${color}`)
            : t('activity.fallback.label');
      return describe(`activity.text.${activity.type}`, { label }, color);
    }
    case 'COMMENT_ADDED':
      return describe('activity.text.COMMENT_ADDED');
    case 'ATTACHMENT_ADDED':
      return describe('activity.text.ATTACHMENT_ADDED', {
        file: or(field(activity, 'fileName'), t('activity.fallback.file')),
      });
    case 'LIST_CREATED':
      return describe('activity.text.LIST_CREATED', {
        list: or(field(activity, 'listTitle'), t('activity.fallback.list')),
      });
    case 'LIST_RENAMED':
      return describe('activity.text.LIST_RENAMED', {
        from: or(field(activity, 'from'), t('activity.fallback.list')),
        to: or(field(activity, 'to'), t('activity.fallback.list')),
      });
    case 'LIST_DELETED':
      return describe('activity.text.LIST_DELETED', {
        list: or(field(activity, 'listTitle'), t('activity.fallback.list')),
      });
    case 'BOARD_RENAMED':
      return describe('activity.text.BOARD_RENAMED', {
        from: or(field(activity, 'from'), t('activity.fallback.board')),
        to: or(field(activity, 'to'), t('activity.fallback.board')),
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
