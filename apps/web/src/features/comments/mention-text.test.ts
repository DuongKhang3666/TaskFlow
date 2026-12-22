import { describe, expect, it } from 'vitest';
import {
  filterMentionCandidates,
  foldText,
  insertMention,
  mentionedUserIds,
  mentionQueryAt,
  splitMentions,
} from './mention-text';

const an = { id: 'u-an', name: 'An' };
const anh = { id: 'u-anh', name: 'Anh Đức' };
const binh = { id: 'u-binh', name: 'Trần Thị Bình' };
const chi = { id: 'u-chi', name: 'Chi Le' };
const members = [an, anh, binh, chi];

describe('foldText', () => {
  it('drops accents and case, including đ', () => {
    expect(foldText('Đức Bình')).toBe('duc binh');
  });
});

describe('mentionQueryAt', () => {
  it('finds the query between the @ and the caret', () => {
    expect(mentionQueryAt('Hi @tr', 6)).toEqual({ start: 3, query: 'tr' });
    expect(mentionQueryAt('@', 1)).toEqual({ start: 0, query: '' });
  });

  it('keeps going over the spaces of a full name', () => {
    expect(mentionQueryAt('@Trần Thị B', 11)).toEqual({ start: 0, query: 'Trần Thị B' });
  });

  it('ignores e-mail addresses, "@ ", a new line and a caret before the @', () => {
    expect(mentionQueryAt('me@site', 7)).toBeNull();
    expect(mentionQueryAt('a @ b', 5)).toBeNull();
    expect(mentionQueryAt('@chi\nnext', 9)).toBeNull();
    expect(mentionQueryAt('hi @chi', 2)).toBeNull();
  });
});

describe('filterMentionCandidates', () => {
  it('matches without accents, name starts first', () => {
    expect(filterMentionCandidates(members, 'binh')).toEqual([binh]);
    expect(filterMentionCandidates(members, 'duc')).toEqual([anh]);
    expect(filterMentionCandidates([binh, { id: 'x', name: 'Thi Vu' }], 'thi')).toEqual([
      { id: 'x', name: 'Thi Vu' },
      binh,
    ]);
  });

  it('lists everyone for an empty query, nobody for an unknown name', () => {
    expect(filterMentionCandidates(members, '')).toEqual(members);
    expect(filterMentionCandidates(members, 'zzz')).toEqual([]);
  });
});

describe('insertMention', () => {
  it('replaces the query and puts the caret after one space', () => {
    expect(insertMention('Hi @ch', { start: 3, query: 'ch' }, 'Chi Le')).toEqual({
      text: 'Hi @Chi Le ',
      caret: 11,
    });
  });

  it('does not double a space that is already there', () => {
    expect(insertMention('Hi @ch there', { start: 3, query: 'ch' }, 'Chi Le')).toEqual({
      text: 'Hi @Chi Le there',
      caret: 11,
    });
  });
});

describe('splitMentions', () => {
  it('marks whole names only and joins back to the body', () => {
    const body = 'Chào @Anh Đức, @An và a@An.vn @Anna';
    const parts = splitMentions(body, members);
    expect(parts.map((part) => part.text).join('')).toBe(body);
    expect(parts.flatMap((part) => (part.kind === 'mention' ? part.user.id : []))).toEqual([
      'u-anh',
      'u-an',
    ]);
  });

  it('does not find a name inside a word that goes on with a combining accent', () => {
    expect(splitMentions('@Ań', members)).toEqual([{ kind: 'text', text: '@Ań' }]);
    // U+0338 has no composed form with "e": it stays a separate character.
    expect(splitMentions('@Chi Le\u0338', members)[0]?.kind).toBe('text');
  });

  it('leaves HTML as plain text', () => {
    expect(splitMentions('<b>x</b>', members)).toEqual([{ kind: 'text', text: '<b>x</b>' }]);
  });
});

describe('mentionedUserIds', () => {
  it('sends only the picked people still in the text, once', () => {
    expect(mentionedUserIds('@Chi Le @Chi Le', [chi, binh], members)).toEqual(['u-chi']);
  });

  it('accepts a name typed by hand', () => {
    expect(mentionedUserIds('Hỏi @An nhé', [], members)).toEqual(['u-an']);
  });

  it('needs a pick to tell members with the same name apart', () => {
    const twin = { id: 'u-chi-2', name: 'Chi Le' };
    expect(mentionedUserIds('@Chi Le', [], [...members, twin])).toEqual([]);
    expect(mentionedUserIds('@Chi Le', [twin], [...members, twin])).toEqual(['u-chi-2']);
  });

  it('keeps an earlier mention of someone who is no longer a member', () => {
    const gone = { id: 'u-gone', name: 'Dung Pham' };
    expect(mentionedUserIds('@Dung Pham xem lại', [gone], members)).toEqual(['u-gone']);
    expect(mentionedUserIds('xem lại', [gone], members)).toEqual([]);
  });

  it('stands for as many people as the name occurs, the latest pick first', () => {
    const twin = { id: 'u-chi-2', name: 'Chi Le' };
    // Picked one, deleted it, picked the other: only the other one is meant.
    expect(mentionedUserIds('@Chi Le', [chi, twin], [...members, twin])).toEqual(['u-chi-2']);
    expect(mentionedUserIds('@Chi Le', [twin, chi], [...members, twin])).toEqual(['u-chi']);
    expect(mentionedUserIds('@Chi Le và @Chi Le', [chi, twin], [...members, twin])).toEqual([
      'u-chi-2',
      'u-chi',
    ]);
  });

  it('matches names and accents typed as separate characters', () => {
    const body = 'Hỏi @Trần Thị Bình nhé'.normalize('NFD');
    expect(mentionedUserIds(body, [], members)).toEqual(['u-binh']);
    const decomposed = { id: 'u-nfd', name: 'Đỗ Hà'.normalize('NFD') };
    expect(mentionedUserIds('@Đỗ Hà', [], [decomposed])).toEqual(['u-nfd']);
  });
});
