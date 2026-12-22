import { describe, expect, it } from 'vitest';
import { orderViewers } from './viewers';

const members = new Map(['me', 'a', 'b', 'c', 'd', 'e', 'f'].map((id) => [id, id.toUpperCase()]));

describe('orderViewers', () => {
  it('puts the current user last', () => {
    expect(orderViewers(['me', 'a', 'b'], members, 'me')).toEqual({
      shown: ['A', 'B', 'ME'],
      extra: 0,
      unknownIds: [],
    });
  });

  it('shows five at most and counts the rest', () => {
    const { shown, extra } = orderViewers(['a', 'b', 'me', 'c', 'd', 'e', 'f'], members, 'me');
    expect(shown).toEqual(['A', 'B', 'C', 'D', 'ME']);
    expect(extra).toBe(2);
  });

  it('counts a user with several ids in the payload once', () => {
    expect(orderViewers(['a', 'a', 'me', 'me'], members, 'me').shown).toEqual(['A', 'ME']);
  });

  it('reports people who are not members yet and is empty without viewers', () => {
    expect(orderViewers(['new', 'me'], members, 'me')).toEqual({
      shown: ['ME'],
      extra: 0,
      unknownIds: ['new'],
    });
    expect(orderViewers([], members, 'me').shown).toEqual([]);
  });
});
