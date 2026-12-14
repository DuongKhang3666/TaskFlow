import type { ActivityDto } from '@taskflow/shared';
import type { Prisma } from '../generated/prisma/client';

/** Columns `ActivityDto` is built from (`workspaceId` stays internal). */
export const ACTIVITY_SELECT = {
  id: true,
  type: true,
  boardId: true,
  cardId: true,
  data: true,
  createdAt: true,
  actor: { select: { id: true, name: true, avatarUrl: true } },
} satisfies Prisma.ActivitySelect;

export type ActivityRow = Prisma.ActivityGetPayload<{ select: typeof ACTIVITY_SELECT }>;

/** `data` is always written as a JSON object by ActivitiesService; anything else maps to `{}`. */
function toData(value: Prisma.JsonValue): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? { ...value } : {};
}

export function toActivityDto(row: ActivityRow): ActivityDto {
  return {
    id: row.id,
    type: row.type,
    actor: row.actor
      ? { id: row.actor.id, name: row.actor.name, avatarUrl: row.actor.avatarUrl }
      : null,
    boardId: row.boardId,
    cardId: row.cardId,
    data: toData(row.data),
    createdAt: row.createdAt.toISOString(),
  };
}
