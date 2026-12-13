import type { DueFilter } from '@taskflow/shared';
import type { CursorParts } from '../common/pagination/cursor';
import { Prisma } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { CARD_SUMMARY_COLUMNS, type CardSummaryRawRow } from './card.queries';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface CardSearchCriteria {
  workspaceId: string;
  /** Free text, matched case-insensitively against title and description. */
  q?: string | undefined;
  boardId?: string | undefined;
  /** Resolved user id (`me` is replaced by the caller before this point). */
  assigneeId?: string | undefined;
  labelId?: string | undefined;
  due?: DueFilter | undefined;
  completed?: boolean | undefined;
  cursor: CursorParts | null;
  /** Rows to fetch: the page size plus one, to know whether there is a next page. */
  take: number;
  now: Date;
}

export interface CardSearchRow extends CardSummaryRawRow {
  boardTitle: string;
  listTitle: string;
}

/** Escapes `\`, `%` and `_` so user input is matched literally by `ILIKE ... ESCAPE '\'`. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/** `due` semantics of spec 8.8. Only overdue ignores cards that are already completed. */
function dueCondition(due: DueFilter, now: Date): Prisma.Sql {
  switch (due) {
    case 'overdue':
      return Prisma.sql`c.due_at < ${now}::timestamptz AND c.completed_at IS NULL`;
    case 'next24h':
      return Prisma.sql`c.due_at >= ${now}::timestamptz AND c.due_at < ${new Date(now.getTime() + DAY_MS)}::timestamptz`;
    case 'next7d':
      return Prisma.sql`c.due_at >= ${now}::timestamptz AND c.due_at < ${new Date(now.getTime() + 7 * DAY_MS)}::timestamptz`;
    case 'none':
      return Prisma.sql`c.due_at IS NULL`;
  }
}

/** Every value is a bound parameter; only fixed SQL text is concatenated. */
export function buildSearchConditions(criteria: CardSearchCriteria): Prisma.Sql[] {
  const conditions: Prisma.Sql[] = [Prisma.sql`b.workspace_id = ${criteria.workspaceId}::uuid`];
  if (criteria.boardId !== undefined) {
    conditions.push(Prisma.sql`c.board_id = ${criteria.boardId}::uuid`);
  }
  if (criteria.q !== undefined && criteria.q.length > 0) {
    const pattern = `%${escapeLike(criteria.q)}%`;
    conditions.push(
      Prisma.sql`(c.title ILIKE ${pattern} ESCAPE '\\' OR c.description ILIKE ${pattern} ESCAPE '\\')`,
    );
  }
  if (criteria.assigneeId !== undefined) {
    conditions.push(
      Prisma.sql`EXISTS (SELECT 1 FROM card_assignees sa WHERE sa.card_id = c.id AND sa.user_id = ${criteria.assigneeId}::uuid)`,
    );
  }
  if (criteria.labelId !== undefined) {
    conditions.push(
      Prisma.sql`EXISTS (SELECT 1 FROM card_labels sl WHERE sl.card_id = c.id AND sl.label_id = ${criteria.labelId}::uuid)`,
    );
  }
  if (criteria.due !== undefined) {
    conditions.push(dueCondition(criteria.due, criteria.now));
  }
  if (criteria.completed !== undefined) {
    conditions.push(
      criteria.completed
        ? Prisma.sql`c.completed_at IS NOT NULL`
        : Prisma.sql`c.completed_at IS NULL`,
    );
  }
  if (criteria.cursor) {
    conditions.push(
      Prisma.sql`(c.updated_at, c.id) < (${criteria.cursor.date}::timestamptz, ${criteria.cursor.id}::uuid)`,
    );
  }
  return conditions;
}

/**
 * One statement: cards of the workspace's boards, newest `updatedAt` first, keyset-paginated on
 * `(updated_at, id)`. Parameterised `$queryRaw` (never the Unsafe variant): the summary needs the
 * correlated counters of `CARD_SUMMARY_COLUMNS` and must not transfer descriptions.
 */
export function findCardSearchRows(
  prisma: Pick<PrismaService, '$queryRaw'>,
  criteria: CardSearchCriteria,
): Promise<CardSearchRow[]> {
  const where = Prisma.join(buildSearchConditions(criteria), ' AND ');
  return prisma.$queryRaw<CardSearchRow[]>(Prisma.sql`
    SELECT ${CARD_SUMMARY_COLUMNS},
           b.title AS "boardTitle",
           l.title AS "listTitle"
    FROM cards c
    JOIN boards b ON b.id = c.board_id
    JOIN lists l ON l.id = c.list_id
    WHERE ${where}
    ORDER BY c.updated_at DESC, c.id DESC
    LIMIT ${criteria.take}`);
}
