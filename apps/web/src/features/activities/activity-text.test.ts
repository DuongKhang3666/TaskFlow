import {
  ACTIVITY_TYPES,
  type ActivityDataByType,
  type ActivityDto,
  type ActivityType,
  type Locale,
} from '@taskflow/shared';
import { describe, expect, it } from 'vitest';
import { interpolate, type TranslateFn } from '../../i18n/I18nProvider';
import { en } from '../../i18n/locales/en';
import { vi as vietnamese } from '../../i18n/locales/vi';
import type { Messages } from '../../i18n/messages';
import { formatDateTime, formatNumber } from '../../lib/format';
import {
  type ActivityFormatters,
  activitySentence,
  describeActivity,
  splitTemplate,
} from './activity-text';

const DICTIONARIES: Record<Locale, Messages> = { vi: vietnamese, en };

function translator(locale: Locale): TranslateFn {
  return (key, params) => {
    let node: unknown = DICTIONARIES[locale];
    for (const part of key.split('.')) {
      node = (node as Record<string, unknown> | undefined)?.[part];
    }
    return interpolate(typeof node === 'string' ? node : key, params);
  };
}

function formatters(locale: Locale): ActivityFormatters {
  return {
    locale,
    dateTime: (value, options) => formatDateTime(locale, value, options),
    number: (value, options) => formatNumber(locale, value, options),
  };
}

const ID = '00000000-0000-4000-8000-000000000001';
const DUE = '2026-06-02T09:30:00.000Z';

/** A complete snapshot for every type (the compiler checks the shapes against the contract). */
const SAMPLE_DATA: { [K in ActivityType]: ActivityDataByType[K] } = {
  CARD_CREATED: { cardTitle: 'Write docs', listId: ID, listTitle: 'Todo' },
  CARD_RENAMED: { cardTitle: 'Write docs', from: 'Docs', to: 'Write docs' },
  CARD_MOVED: {
    cardTitle: 'Write docs',
    fromListId: ID,
    fromListTitle: 'Todo',
    toListId: ID,
    toListTitle: 'Done',
  },
  CARD_DELETED: { cardTitle: 'Write docs' },
  CARD_DUE_CHANGED: { cardTitle: 'Write docs', from: null, to: DUE },
  CARD_COMPLETED: { cardTitle: 'Write docs' },
  CARD_REOPENED: { cardTitle: 'Write docs' },
  CARD_ASSIGNEE_ADDED: { cardTitle: 'Write docs', assigneeId: ID, assigneeName: 'Binh' },
  CARD_ASSIGNEE_REMOVED: { cardTitle: 'Write docs', assigneeId: ID, assigneeName: 'Binh' },
  CARD_LABEL_ADDED: { cardTitle: 'Write docs', labelId: ID, labelName: 'Bug', labelColor: 'RED' },
  CARD_LABEL_REMOVED: {
    cardTitle: 'Write docs',
    labelId: ID,
    labelName: 'Bug',
    labelColor: 'RED',
  },
  COMMENT_ADDED: { cardTitle: 'Write docs', commentId: ID },
  ATTACHMENT_ADDED: { cardTitle: 'Write docs', attachmentId: ID, fileName: 'spec.pdf' },
  LIST_CREATED: { listId: ID, listTitle: 'Todo' },
  LIST_RENAMED: { listId: ID, listTitle: 'Doing', from: 'Todo', to: 'Doing' },
  LIST_DELETED: { listId: ID, listTitle: 'Todo', cardCount: 3 },
  BOARD_RENAMED: { from: 'Old board', to: 'New board' },
};

function activity(
  type: ActivityType,
  data: Record<string, unknown>,
  actorName: string | null = 'An',
): ActivityDto {
  return {
    id: ID,
    type,
    actor: actorName === null ? null : { id: ID, name: actorName, avatarUrl: null },
    boardId: ID,
    cardId: null,
    data,
    createdAt: '2026-06-01T12:00:00.000Z',
  };
}

function sentence(value: ActivityDto, locale: Locale = 'en'): string {
  const t = translator(locale);
  return activitySentence(describeActivity(value, t, formatters(locale)), t);
}

describe('splitTemplate', () => {
  it('splits text and {param} parts in order', () => {
    expect(splitTemplate('{actor} moved {card} from {from}.')).toEqual([
      { kind: 'param', name: 'actor' },
      { kind: 'text', value: ' moved ' },
      { kind: 'param', name: 'card' },
      { kind: 'text', value: ' from ' },
      { kind: 'param', name: 'from' },
      { kind: 'text', value: '.' },
    ]);
  });

  it('handles adjacent params, plain text and the empty string', () => {
    expect(splitTemplate('{a}{b}')).toEqual([
      { kind: 'param', name: 'a' },
      { kind: 'param', name: 'b' },
    ]);
    expect(splitTemplate('no params')).toEqual([{ kind: 'text', value: 'no params' }]);
    expect(splitTemplate('')).toEqual([]);
  });

  it('leaves braces that are not a placeholder as text', () => {
    expect(splitTemplate('a {not a param} b')).toEqual([
      { kind: 'text', value: 'a {not a param} b' },
    ]);
  });
});

describe('describeActivity: every type in both languages', () => {
  for (const locale of ['vi', 'en'] as const) {
    it.each(ACTIVITY_TYPES)(`${locale}: %s makes a full sentence`, (type) => {
      const text = sentence(activity(type, SAMPLE_DATA[type]), locale);
      expect(text).not.toMatch(/[{}]/);
      expect(text).not.toContain('activity.');
      expect(text.startsWith('An ')).toBe(true);
    });
  }

  it('uses the snapshot values', () => {
    expect(sentence(activity('CARD_MOVED', SAMPLE_DATA.CARD_MOVED))).toBe(
      'An moved Write docs from Todo to Done',
    );
    expect(sentence(activity('CARD_LABEL_ADDED', SAMPLE_DATA.CARD_LABEL_ADDED))).toBe(
      'An added the label Bug to Write docs',
    );
    expect(sentence(activity('BOARD_RENAMED', SAMPLE_DATA.BOARD_RENAMED))).toBe(
      'An renamed the board Old board to New board',
    );
  });

  it('formats the due date in the current language', () => {
    const value = activity('CARD_DUE_CHANGED', SAMPLE_DATA.CARD_DUE_CHANGED);
    expect(sentence(value, 'en')).toContain(formatDateTime('en', DUE));
    expect(sentence(value, 'vi')).toContain(formatDateTime('vi', DUE));
  });
});

describe('describeActivity: fallbacks', () => {
  it('names a missing actor "Someone"', () => {
    expect(sentence(activity('CARD_COMPLETED', { cardTitle: 'X' }, null))).toBe(
      'Someone marked X as complete',
    );
  });

  it('falls back to neutral words when the snapshot is empty', () => {
    expect(sentence(activity('CARD_COMPLETED', {}))).toBe('An marked a card as complete');
    expect(sentence(activity('CARD_MOVED', {}))).toBe('An moved a card from a list to a list');
    expect(sentence(activity('CARD_ASSIGNEE_ADDED', {}))).toBe('An assigned a member to a card');
    expect(sentence(activity('ATTACHMENT_ADDED', {}))).toBe('An attached a file to a card');
    expect(sentence(activity('LIST_CREATED', {}))).toBe('An added the list a list');
    expect(sentence(activity('BOARD_RENAMED', {}))).toBe(
      'An renamed the board the board to the board',
    );
  });

  it('ignores values of the wrong type and blank strings', () => {
    expect(sentence(activity('CARD_REOPENED', { cardTitle: 42 }))).toBe('An reopened a card');
    expect(sentence(activity('CARD_REOPENED', { cardTitle: '   ' }))).toBe('An reopened a card');
  });

  it('CARD_CREATED without a list title drops the list part', () => {
    expect(sentence(activity('CARD_CREATED', { cardTitle: 'X' }))).toBe('An created the card X');
    expect(sentence(activity('CARD_CREATED', { cardTitle: 'X', listTitle: 'Todo' }))).toBe(
      'An added X to Todo',
    );
  });

  it('CARD_RENAMED without `to` shows the card title', () => {
    expect(sentence(activity('CARD_RENAMED', { cardTitle: 'Now', from: 'Before' }))).toBe(
      'An renamed the card Before to Now',
    );
  });

  it('CARD_DUE_CHANGED without a valid `to` reads as removed', () => {
    const removed = 'An removed the due date of X';
    expect(sentence(activity('CARD_DUE_CHANGED', { cardTitle: 'X', to: null }))).toBe(removed);
    expect(sentence(activity('CARD_DUE_CHANGED', { cardTitle: 'X', to: 'soon' }))).toBe(removed);
  });

  it('names an unnamed label by its color, else "a label"', () => {
    const t = translator('en');
    const colored = describeActivity(
      activity('CARD_LABEL_REMOVED', { cardTitle: 'X', labelName: '', labelColor: 'GREEN' }),
      t,
      formatters('en'),
    );
    expect(colored.labelColor).toBe('GREEN');
    expect(colored.params.label).toBe(t('label.colors.GREEN'));

    const unknown = describeActivity(
      activity('CARD_LABEL_REMOVED', { cardTitle: 'X', labelColor: 'chartreuse' }),
      t,
      formatters('en'),
    );
    expect(unknown.labelColor).toBeNull();
    expect(unknown.params.label).toBe('a label');
  });

  it('LIST_DELETED shows the card count only when there were cards', () => {
    const deleted = (cardCount: unknown) =>
      sentence(activity('LIST_DELETED', { listTitle: 'Todo', cardCount }));
    expect(deleted(0)).toBe('An deleted the list Todo');
    expect(deleted(undefined)).toBe('An deleted the list Todo');
    expect(deleted('3')).toBe('An deleted the list Todo');
    expect(deleted(1)).toBe('An deleted the list Todo and its 1 card');
    expect(deleted(1200)).toBe('An deleted the list Todo and its 1,200 cards');
    expect(sentence(activity('LIST_DELETED', { listTitle: 'Todo', cardCount: 2 }), 'vi')).toBe(
      'An đã xoá danh sách Todo cùng 2 card',
    );
  });

  it('an unknown type (newer server) still reads as a sentence', () => {
    const value = { ...activity('CARD_COMPLETED', {}), type: 'CARD_ARCHIVED' } as unknown;
    expect(sentence(value as ActivityDto)).toBe('An updated the board');
  });
});
