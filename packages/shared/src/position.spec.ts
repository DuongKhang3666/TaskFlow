import {
  compareByPosition,
  generateKeyAfter,
  generateKeyBetween,
  positionAfter,
} from './position.js';

describe('position', () => {
  it('creates a first key', () => {
    expect(typeof generateKeyBetween(null, null)).toBe('string');
  });

  it('creates keys before, after and between', () => {
    const middle = generateKeyBetween(null, null);
    const before = generateKeyBetween(null, middle);
    const after = generateKeyBetween(middle, null);
    const between = generateKeyBetween(before, middle);
    expect(before < middle).toBe(true);
    expect(after > middle).toBe(true);
    expect(before < between && between < middle).toBe(true);
  });

  it('keeps byte order after 1000 inserts at the same spot (COLLATE "C")', () => {
    const first = generateKeyBetween(null, null);
    let last = generateKeyAfter(first);
    const keys = [first, last];
    for (let i = 0; i < 1000; i += 1) {
      last = generateKeyBetween(first, last);
      keys.push(last);
    }
    const sorted = [...keys].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    expect(new Set(keys).size).toBe(keys.length);
    expect(sorted[0]).toBe(first);
    // every new key was inserted right after `first`, so the newest one is second
    expect(sorted[1]).toBe(last);
  });

  it('throws when a >= b', () => {
    const key = generateKeyBetween(null, null);
    expect(() => generateKeyBetween(key, key)).toThrow(RangeError);
    expect(() => generateKeyBetween(generateKeyAfter(key), key)).toThrow(RangeError);
  });

  describe('positionAfter', () => {
    const a = { id: 'a', position: generateKeyBetween(null, null) };
    const b = { id: 'b', position: generateKeyAfter(a.position) };
    const c = { id: 'c', position: generateKeyAfter(b.position) };

    it('drops at the top when afterId is null', () => {
      expect(positionAfter([b, a, c], null)! < a.position).toBe(true);
    });

    it('drops between two items', () => {
      const position = positionAfter([c, a, b], 'a')!;
      expect(a.position < position && position < b.position).toBe(true);
    });

    it('drops at the end', () => {
      expect(positionAfter([a, b, c], 'c')! > c.position).toBe(true);
    });

    it('handles an empty list', () => {
      expect(typeof positionAfter([], null)).toBe('string');
    });

    it('returns null when afterId is not a sibling', () => {
      expect(positionAfter([a, b], 'missing')).toBeNull();
    });

    it('survives duplicated keys left by concurrent moves', () => {
      const twin = { id: 'b2', position: b.position };
      const position = positionAfter([a, b, twin, c], 'b')!;
      expect(b.position < position && position < c.position).toBe(true);
    });
  });

  it('sorts by position then id', () => {
    const items = [
      { id: 'b', position: 'a1' },
      { id: 'a', position: 'a1' },
      { id: 'c', position: 'a0' },
    ];
    expect(items.sort(compareByPosition).map((item) => item.id)).toEqual(['c', 'a', 'b']);
  });
});
