import { comparePositions, generateKeyBetween } from '@taskflow/shared';
import { computeMovePosition, type Positioned } from './move-position';

const k1 = generateKeyBetween(null, null);
const k2 = generateKeyBetween(k1, null);
const k3 = generateKeyBetween(k2, null);
const items: Positioned[] = [
  { id: 'a', position: k1 },
  { id: 'b', position: k2 },
  { id: 'c', position: k3 },
];

describe('computeMovePosition', () => {
  it('puts the item at the head when afterId is null', () => {
    const position = computeMovePosition(items, 'x', null);
    expect(position).not.toBeNull();
    expect(comparePositions(position!, k1)).toBeLessThan(0);
  });

  it('puts the item at the tail when afterId is the last sibling', () => {
    const position = computeMovePosition(items, 'x', 'c');
    expect(comparePositions(position!, k3)).toBeGreaterThan(0);
  });

  it('puts the item between two siblings', () => {
    const position = computeMovePosition(items, 'x', 'a');
    expect(comparePositions(position!, k1)).toBeGreaterThan(0);
    expect(comparePositions(position!, k2)).toBeLessThan(0);
  });

  it('returns the first key for an empty target', () => {
    expect(computeMovePosition([], 'x', null)).toBe(k1);
  });

  it('skips the moved item itself when looking for the next sibling', () => {
    // b moves after a: its own key (k2) is ignored, so the gap is a..c.
    const position = computeMovePosition(items, 'b', 'a');
    expect(comparePositions(position!, k1)).toBeGreaterThan(0);
    expect(comparePositions(position!, k3)).toBeLessThan(0);
  });

  it('moving the head after the last item lands after it', () => {
    const position = computeMovePosition(items, 'a', 'c');
    expect(comparePositions(position!, k3)).toBeGreaterThan(0);
  });

  it('is a conflict when afterId is the moved item itself', () => {
    expect(computeMovePosition(items, 'b', 'b')).toBeNull();
  });

  it('is a conflict when afterId is not among the siblings', () => {
    expect(computeMovePosition(items, 'x', 'unknown')).toBeNull();
    expect(computeMovePosition([], 'x', 'a')).toBeNull();
  });

  it('does not depend on the order of the input array', () => {
    const shuffled = [items[2]!, items[0]!, items[1]!];
    expect(computeMovePosition(shuffled, 'x', 'a')).toBe(computeMovePosition(items, 'x', 'a'));
  });

  it('lands after duplicated keys left by concurrent moves', () => {
    const dup: Positioned[] = [
      { id: 'a', position: k1 },
      { id: 'b', position: k2 },
      { id: 'c', position: k2 },
      { id: 'd', position: k3 },
    ];
    const position = computeMovePosition(dup, 'x', 'b');
    expect(comparePositions(position!, k2)).toBeGreaterThan(0);
    expect(comparePositions(position!, k3)).toBeLessThan(0);
  });

  it('keeps 100 consecutive drops at the same slot in order', () => {
    let list: Positioned[] = [{ id: 'first', position: k1 }];
    for (let i = 0; i < 100; i += 1) {
      const position = computeMovePosition(list, `n${i}`, 'first')!;
      list = [...list, { id: `n${i}`, position }];
    }
    const ordered = [...list].sort((a, b) => comparePositions(a.position, b.position));
    expect(ordered[0]!.id).toBe('first');
    expect(ordered.slice(1).map((item) => item.id)).toEqual(
      Array.from({ length: 100 }, (_, i) => `n${99 - i}`),
    );
  });
});
