import { ErrorCode } from '@taskflow/shared';
import { AppError } from '../errors/app-error';
import { decodeCursor, encodeCursor, toPage } from './cursor';

const ID = '3f1c2b9e-8a4d-4c6e-9b1a-2d3e4f5a6b7c';

describe('cursor', () => {
  it('round-trips', () => {
    const date = new Date('2026-12-12T08:30:00.000Z');
    expect(decodeCursor(encodeCursor(date, ID))).toEqual({ date, id: ID });
  });

  it.each([
    'garbage',
    Buffer.from('not-a-date|' + ID).toString('base64url'),
    Buffer.from('2026-12-12T08:30:00.000Z|not-a-uuid').toString('base64url'),
    Buffer.from(`2026-12-12T08:30:00.000Z|${ID}|extra`).toString('base64url'),
  ])('rejects %s with VALIDATION_ERROR', (cursor) => {
    try {
      decodeCursor(cursor);
      throw new Error('expected decodeCursor to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe(ErrorCode.VALIDATION_ERROR);
      expect((error as AppError).details).toEqual([{ path: 'cursor', message: 'Invalid cursor' }]);
    }
  });

  it('builds pages from limit + 1 rows', () => {
    const rows = [1, 2, 3].map((n) => ({ id: ID, createdAt: new Date(Date.UTC(2026, 0, n)) }));
    const page = toPage(
      rows,
      2,
      (row) => ({ date: row.createdAt, id: row.id }),
      (row) => row.createdAt.getUTCDate(),
    );
    expect(page.items).toEqual([1, 2]);
    expect(page.nextCursor).toBe(encodeCursor(rows[1]!.createdAt, ID));
    expect(
      toPage(
        rows.slice(0, 2),
        2,
        (row) => ({ date: row.createdAt, id: row.id }),
        (r) => r,
      ).nextCursor,
    ).toBeNull();
  });
});
