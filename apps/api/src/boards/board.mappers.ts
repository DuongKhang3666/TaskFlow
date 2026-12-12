import type { BoardDto, BoardMemberDto, LabelDto } from '@taskflow/shared';
import type { BoardRef } from '../events/domain-events';
import type { Prisma } from '../generated/prisma/client';

/** Prisma `select` fragments for the board DTOs (only the fields the DTOs need). */
export const BOARD_SELECT = {
  id: true,
  workspaceId: true,
  title: true,
  color: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.BoardSelect;

export type BoardRow = Prisma.BoardGetPayload<{ select: typeof BOARD_SELECT }>;

export function toBoardDto(row: BoardRow): BoardDto {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    title: row.title,
    color: row.color,
    createdById: row.createdById,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toBoardRef(row: { id: string; title: string }): BoardRef {
  return { id: row.id, title: row.title };
}

export function toLabelDto(row: {
  id: string;
  boardId: string;
  name: string;
  color: LabelDto['color'];
}): LabelDto {
  return { id: row.id, boardId: row.boardId, name: row.name, color: row.color };
}

export function toBoardMemberDto(row: {
  role: BoardMemberDto['role'];
  user: { id: string; name: string; avatarUrl: string | null };
}): BoardMemberDto {
  return {
    userId: row.user.id,
    name: row.user.name,
    avatarUrl: row.user.avatarUrl,
    role: row.role,
  };
}
