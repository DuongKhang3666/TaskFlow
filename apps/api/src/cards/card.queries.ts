import { Prisma } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import type { CardSummaryParts } from './card.mappers';

/**
 * Select list of `CardSummaryParts`, for queries over `cards c`. Assignee/label ids and the
 * counters are correlated sub-selects (no N+1) and the description is never transferred, only
 * `hasDescription`.
 */
export const CARD_SUMMARY_COLUMNS = Prisma.raw(`c.id,
           c.board_id AS "boardId",
           c.list_id AS "listId",
           c.title,
           c.position,
           c.due_at AS "dueAt",
           c.completed_at AS "completedAt",
           c.created_by_id AS "createdById",
           c.created_at AS "createdAt",
           c.updated_at AS "updatedAt",
           (c.description IS NOT NULL AND c.description <> '') AS "hasDescription",
           (SELECT array_agg(ca.user_id ORDER BY ca.assigned_at, ca.user_id)
              FROM card_assignees ca WHERE ca.card_id = c.id) AS "assigneeIds",
           (SELECT array_agg(cl.label_id ORDER BY cl.label_id)
              FROM card_labels cl WHERE cl.card_id = c.id) AS "labelIds",
           (SELECT count(*)::int FROM comments cm WHERE cm.card_id = c.id) AS "commentCount",
           (SELECT count(*)::int FROM attachments a WHERE a.card_id = c.id) AS "attachmentCount",
           (SELECT count(*)::int FROM checklist_items ci WHERE ci.card_id = c.id) AS "checklistTotal",
           (SELECT count(*)::int FROM checklist_items ci
             WHERE ci.card_id = c.id AND ci.done) AS "checklistDone"`);

export interface CardSummaryRawRow extends Omit<CardSummaryParts, 'assigneeIds' | 'labelIds'> {
  assigneeIds: string[] | null;
  labelIds: string[] | null;
}

/**
 * All cards of a board for `GET /boards/:boardId`, ordered by `(position, id)` (COLLATE "C"), in
 * ONE statement. Assignee/label ids and the counters are correlated sub-selects, so there is no
 * N+1, and the (up to 10 000 characters) description is never transferred: only `hasDescription`.
 */
export async function findBoardCardSummaries(
  prisma: Pick<PrismaService, '$queryRaw'>,
  boardId: string,
): Promise<CardSummaryParts[]> {
  const rows = await prisma.$queryRaw<CardSummaryRawRow[]>(Prisma.sql`
    SELECT ${CARD_SUMMARY_COLUMNS}
    FROM cards c
    WHERE c.board_id = ${boardId}::uuid
    ORDER BY c.position, c.id`);
  return rows.map((row) => toSummaryParts(row));
}

/** `array_agg` over no rows is NULL: map it to an empty array. */
export function toSummaryParts(row: CardSummaryRawRow): CardSummaryParts {
  return { ...row, assigneeIds: row.assigneeIds ?? [], labelIds: row.labelIds ?? [] };
}
