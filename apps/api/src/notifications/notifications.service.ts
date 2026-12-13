import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type {
  NotificationDataByType,
  NotificationDto,
  NotificationsQuery,
  NotificationType,
  Paginated,
  ReadAllResponse,
  UnreadCountDto,
} from '@taskflow/shared';
import { AppError } from '../common/errors/app-error';
import { decodeCursor, toPage } from '../common/pagination/cursor';
import { DOMAIN_EVENTS } from '../events/domain-events';
import { DomainEvents } from '../events/domain-events.service';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NOTIFICATION_SELECT, toNotificationDto } from './notification.mappers';

/** One notification to store: `type` + display snapshot only, never rendered text (spec 5.7). */
export type NewNotification = {
  [K in NotificationType]: {
    /** Recipient. */
    userId: string;
    type: K;
    actorId: string | null;
    workspaceId: string | null;
    boardId: string | null;
    cardId: string | null;
    data: NotificationDataByType[K];
  };
}[NotificationType];

/** What the stored rows inherit from the domain event that caused them. */
export interface NotificationSource {
  clientMutationId: string | null;
}

/**
 * Stores notifications and serves the recipient's API (spec 8.8). Only the recipient ever sees a
 * notification: every read/write filters on `userId`, so another user's id answers 404.
 */
@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: DomainEvents,
  ) {}

  /**
   * Inserts the rows in one statement, then emits `notification.created` per row (after the
   * insert committed); RealtimeListener turns each into `notification:created` on `user:{id}`.
   */
  async createMany(
    source: NotificationSource,
    notifications: readonly NewNotification[],
  ): Promise<NotificationDto[]> {
    if (notifications.length === 0) {
      return [];
    }
    const rows = await this.prisma.notification.createManyAndReturn({
      data: notifications.map((notification) => ({
        userId: notification.userId,
        type: notification.type,
        actorId: notification.actorId,
        workspaceId: notification.workspaceId,
        boardId: notification.boardId,
        cardId: notification.cardId,
        data: notification.data satisfies Prisma.InputJsonObject,
      })),
      select: { ...NOTIFICATION_SELECT, userId: true },
    });

    return rows.map((row) => {
      const notification = toNotificationDto(row);
      this.events.emit(DOMAIN_EVENTS.NOTIFICATION_CREATED, {
        eventId: randomUUID(),
        actorId: notification.actor?.id ?? null,
        clientMutationId: source.clientMutationId,
        workspaceId: notification.workspaceId,
        boardId: notification.boardId,
        occurredAt: notification.createdAt,
        recipientId: row.userId,
        notification,
      });
      return notification;
    });
  }

  /** Ids among `userIds` that are members of the workspace right now. */
  async currentMemberIds(workspaceId: string, userIds: readonly string[]): Promise<Set<string>> {
    const candidates = [...new Set(userIds)];
    if (candidates.length === 0) {
      return new Set();
    }
    const members = await this.prisma.workspaceMember.findMany({
      where: { workspaceId, userId: { in: candidates } },
      select: { userId: true },
    });
    return new Set(members.map((member) => member.userId));
  }

  /** `GET /notifications`: newest first, cursor `<createdAt>|<id>` (spec 8.1). */
  async list(userId: string, query: NotificationsQuery): Promise<Paginated<NotificationDto>> {
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    const where: Prisma.NotificationWhereInput = { userId };
    if (query.unreadOnly) {
      where.readAt = null;
    }
    if (cursor) {
      where.OR = [
        { createdAt: { lt: cursor.date } },
        { createdAt: cursor.date, id: { lt: cursor.id } },
      ];
    }
    const rows = await this.prisma.notification.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      select: NOTIFICATION_SELECT,
    });
    return toPage(
      rows,
      query.limit,
      (row) => ({ date: row.createdAt, id: row.id }),
      toNotificationDto,
    );
  }

  async unreadCount(userId: string): Promise<UnreadCountDto> {
    const count = await this.prisma.notification.count({ where: { userId, readAt: null } });
    return { count };
  }

  /** Idempotent: an already read notification keeps its first `readAt`. */
  async markRead(userId: string, notificationId: string): Promise<NotificationDto> {
    await this.prisma.notification.updateMany({
      where: { id: notificationId, userId, readAt: null },
      data: { readAt: new Date() },
    });
    const row = await this.prisma.notification.findFirst({
      where: { id: notificationId, userId },
      select: NOTIFICATION_SELECT,
    });
    if (!row) {
      throw AppError.notFound();
    }
    return toNotificationDto(row);
  }

  async markAllRead(userId: string): Promise<ReadAllResponse> {
    const { count } = await this.prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { updated: count };
  }
}
