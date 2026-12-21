import type { ListDto } from '@taskflow/shared';
import type { ListRef } from '../events/domain-events';
import type { Prisma } from '../generated/prisma/client';

export const LIST_SELECT = {
  id: true,
  boardId: true,
  title: true,
  color: true,
  position: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ListSelect;

export type ListRow = Prisma.ListGetPayload<{ select: typeof LIST_SELECT }>;

export function toListDto(row: ListRow): ListDto {
  return {
    id: row.id,
    boardId: row.boardId,
    title: row.title,
    color: row.color,
    position: row.position,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toListRef(row: { id: string; title: string }): ListRef {
  return { id: row.id, title: row.title };
}
