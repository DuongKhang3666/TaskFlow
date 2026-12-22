import { describe, expect, it } from 'vitest';
import { getInitial } from './Avatar';

describe('getInitial', () => {
  it.each([
    ['Nguyễn Văn An', 'A'],
    ['Tran Thi Binh', 'B'],
    ['Đỗ Ánh', 'Á'],
    ['Chi Le', 'C'],
    ['Emma Stone', 'E'],
    ['madonna', 'M'],
    ['   ', '?'],
  ])('%s -> %s', (name, initial) => {
    expect(getInitial(name)).toBe(initial);
  });
});
