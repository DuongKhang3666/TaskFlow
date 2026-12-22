import { describe, expect, it } from 'vitest';
import { type BoardLayout, type Box, intersects, invert, planCards, planLists } from './flip';

const viewport: Box = { left: 0, top: 0, width: 1000, height: 600 };
const box = (left: number, top: number): Box => ({ left, top, width: 240, height: 80 });

function layout(
  lists: Record<string, Box>,
  cards: Record<string, [listId: string, box: Box]>,
): BoardLayout {
  return {
    lists: new Map(Object.entries(lists)),
    cards: new Map(Object.entries(cards).map(([id, [listId, b]]) => [id, { listId, box: b }])),
  };
}

const lists = { a: box(0, 0), b: box(260, 0) };

describe('invert / intersects', () => {
  it('gives the offset back to the first place, ignoring rounding', () => {
    expect(invert(box(10, 20), box(110, 0))).toEqual({ x: -100, y: 20 });
    expect(invert(box(10, 20), box(10.4, 20.4))).toBeNull();
  });

  it('does not count touching edges as visible', () => {
    expect(intersects(box(1000, 0), viewport)).toBe(false);
    expect(intersects(box(999, 0), viewport)).toBe(true);
  });
});

describe('planCards', () => {
  it('sends a card that changed list across the board and slides its neighbours', () => {
    const first = layout(lists, { x: ['a', box(0, 50)], y: ['a', box(0, 140)] });
    const last = layout(lists, { x: ['b', box(260, 50)], y: ['a', box(0, 50)] });
    expect(planCards(first, last, viewport)).toEqual([
      { id: 'x', kind: 'travel', from: { x: -260, y: 0 } },
      { id: 'y', kind: 'slide', from: { x: 0, y: 90 } },
    ]);
  });

  it('skips cards that are outside the viewport before and after', () => {
    const first = layout(lists, { x: ['a', box(0, 700)] });
    const last = layout(lists, { x: ['a', box(0, 900)] });
    expect(planCards(first, last, viewport)).toEqual([]);
  });

  it('enters new cards and exits removed ones, but not together with their list', () => {
    const first = layout({ a: lists.a }, { old: ['a', box(0, 50)] });
    const last = layout(lists, { new: ['a', box(0, 50)], other: ['b', box(260, 50)] });
    expect(planCards(first, last, viewport)).toEqual([
      { id: 'new', kind: 'enter' },
      { id: 'old', kind: 'exit' },
    ]);
  });

  it('does not add the shift of the list to its cards', () => {
    const first = layout(lists, { x: ['a', box(0, 50)] });
    const last = layout({ b: box(0, 0), a: box(260, 0) }, { x: ['a', box(260, 50)] });
    expect(planCards(first, last, viewport)).toEqual([]);
  });

  it('plans nothing when nothing moved', () => {
    const same = layout(lists, { x: ['a', box(0, 50)] });
    expect(planCards(same, same, viewport)).toEqual([]);
    expect(planLists(same, same, viewport)).toEqual([]);
  });
});

describe('planLists', () => {
  it('slides swapped lists sideways only', () => {
    const last = layout({ b: box(0, 12), a: box(260, 12) }, {});
    expect(planLists(layout(lists, {}), last, viewport)).toEqual([
      { id: 'b', kind: 'slide', from: { x: 260, y: 0 } },
      { id: 'a', kind: 'slide', from: { x: -260, y: 0 } },
    ]);
  });

  it('enters and exits visible lists', () => {
    const first = layout({ a: box(0, 0), far: box(4000, 0) }, {});
    const last = layout({ c: box(0, 0) }, {});
    expect(planLists(first, last, viewport)).toEqual([
      { id: 'c', kind: 'enter' },
      { id: 'a', kind: 'exit' },
    ]);
  });
});
