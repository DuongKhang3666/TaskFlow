import type { CommentDto } from '@taskflow/shared';
import type { Prisma } from '../generated/prisma/client';
import { USER_SUMMARY_SELECT } from '../workspaces/workspace.mappers';

export const COMMENT_SELECT = {
  id: true,
  cardId: true,
  body: true,
  createdAt: true,
  updatedAt: true,
  author: { select: USER_SUMMARY_SELECT },
} satisfies Prisma.CommentSelect;

export type CommentRow = Prisma.CommentGetPayload<{ select: typeof COMMENT_SELECT }>;

export function toCommentDto(row: CommentRow): CommentDto {
  return {
    id: row.id,
    cardId: row.cardId,
    author: { id: row.author.id, name: row.author.name, avatarUrl: row.author.avatarUrl },
    body: row.body,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
