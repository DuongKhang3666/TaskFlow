import type { NotificationDto } from '@taskflow/shared';
import type { Prisma } from '../generated/prisma/client';

/** Columns `NotificationDto` is built from (the recipient `userId` is never exposed). */
export const NOTIFICATION_SELECT = {
  id: true,
  type: true,
  workspaceId: true,
  boardId: true,
  cardId: true,
  data: true,
  readAt: true,
  createdAt: true,
  actor: { select: { id: true, name: true, avatarUrl: true } },
} satisfies Prisma.NotificationSelect;

export type NotificationRow = Prisma.NotificationGetPayload<{ select: typeof NOTIFICATION_SELECT }>;

/** `data` is always written as a JSON object by NotificationsService; anything else maps to `{}`. */
function toData(value: Prisma.JsonValue): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? { ...value } : {};
}

export function toNotificationDto(row: NotificationRow): NotificationDto {
  return {
    id: row.id,
    type: row.type,
    actor: row.actor
      ? { id: row.actor.id, name: row.actor.name, avatarUrl: row.actor.avatarUrl }
      : null,
    workspaceId: row.workspaceId,
    boardId: row.boardId,
    cardId: row.cardId,
    data: toData(row.data),
    readAt: row.readAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}
