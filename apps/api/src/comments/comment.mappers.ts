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
  mentions: { select: { user: { select: USER_SUMMARY_SELECT } }, orderBy: { userId: 'asc' } },
} satisfies Prisma.CommentSelect;

export type CommentRow = Prisma.CommentGetPayload<{ select: typeof COMMENT_SELECT }>;

export function toCommentDto(row: CommentRow): CommentDto {
  return {
    id: row.id,
    cardId: row.cardId,
    author: { id: row.author.id, name: row.author.name, avatarUrl: row.author.avatarUrl },
    body: row.body,
    mentions: row.mentions.map(({ user }) => ({
      id: user.id,
      name: user.name,
      avatarUrl: user.avatarUrl,
    })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
