import { PAGINATION, type Paginated } from '@taskflow/shared';
import { z } from 'zod';
import { AppError } from '../errors/app-error';

/** Decoded cursor: the sort timestamp and the id of the last item of the previous page. */
export interface CursorParts {
  date: Date;
  id: string;
}

const uuid = z.uuid();

/** Cursor = base64url of `<ISO date>|<uuid>` (spec 8.1). */
export function encodeCursor(date: Date, id: string): string {
  return Buffer.from(`${date.toISOString()}|${id}`, 'utf8').toString('base64url');
}

/** Throws `400 VALIDATION_ERROR` (path `cursor`) for anything that is not a cursor we issued. */
export function decodeCursor(cursor: string): CursorParts {
  const invalid = () => AppError.validation([{ path: 'cursor', message: 'Invalid cursor' }]);
  const decoded = Buffer.from(cursor, 'base64url').toString('utf8');
  const [iso, id, extra] = decoded.split('|');
  if (!iso || !id || extra !== undefined || !uuid.safeParse(id).success) {
    throw invalid();
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime()) || date.toISOString() !== iso) {
    throw invalid();
  }
  return { date, id };
}

/**
 * Builds a page from rows fetched with `take: limit + 1` and ordered by (date DESC, id DESC).
 * Example (newest first):
 *   where: cursor ? { OR: [{ createdAt: { lt: c.date } }, { createdAt: c.date, id: { lt: c.id } }] } : {}
 */
export function toPage<Row, Item>(
  rows: Row[],
  limit: number = PAGINATION.defaultLimit,
  cursorOf: (row: Row) => CursorParts,
  map: (row: Row) => Item,
): Paginated<Item> {
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const last = pageRows[pageRows.length - 1];
  return {
    items: pageRows.map(map),
    nextCursor: hasMore && last ? encodeCursor(cursorOf(last).date, cursorOf(last).id) : null,
  };
}
