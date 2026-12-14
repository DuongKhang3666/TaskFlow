import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import type { ActivityDto, Paginated, PaginationQuery } from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import { decodeCursor, toPage } from '../common/pagination/cursor';
import { type BaseDomainEvent, DOMAIN_EVENTS } from '../events/domain-events';
import { DomainEvents } from '../events/domain-events.service';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { NewActivity } from './activity-data';
import { ACTIVITY_SELECT, type ActivityRow, toActivityDto } from './activity.mappers';

/** Prisma `P2003`: a referenced row (card, board) was deleted after the event was emitted. */
function isForeignKeyViolation(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.name === 'PrismaClientKnownRequestError' &&
    (error as { code?: unknown }).code === 'P2003'
  );
}

/** The domain event's time, so rows keep the order of the operations, not of the listeners. */
function occurredAt(event: BaseDomainEvent): Date {
  const date = new Date(event.occurredAt);
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

/**
 * Activity log (spec 7.2, 8.9, US-ACT-01). Rows are only written from domain events (after the
 * commit that caused them, ADR-24); there is no write API. Reads are board-scoped and follow the
 * usual access rule: a non-member gets 404.
 */
@Injectable()
export class ActivitiesService {
  private readonly logger = new Logger(ActivitiesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly events: DomainEvents,
  ) {}

  /**
   * Inserts the rows of one domain event in one statement, then emits `activity.created` per row;
   * RealtimeListener turns each into `activity:created` on `board:{boardId}`.
   *
   * Races with deletes (the event is handled after its commit, a later request may already have
   * removed a referenced row): a deleted card keeps the row with `cardId = null`, exactly what the
   * `SetNull` FK would have done had the insert come first; a deleted board drops the rows (they
   * would have been cascaded away anyway).
   */
  async record(
    event: BaseDomainEvent,
    boardId: string,
    activities: readonly NewActivity[],
  ): Promise<ActivityDto[]> {
    if (activities.length === 0) {
      return [];
    }
    const rows = await this.insert(event, boardId, activities);
    return rows.map((row) => {
      const activity = toActivityDto(row);
      this.events.emit(DOMAIN_EVENTS.ACTIVITY_CREATED, {
        eventId: randomUUID(),
        actorId: event.actorId,
        clientMutationId: event.clientMutationId,
        workspaceId: event.workspaceId,
        boardId,
        occurredAt: activity.createdAt,
        activity,
      });
      return activity;
    });
  }

  /** `GET /boards/:boardId/activities` (board:read), newest first. */
  async listForBoard(
    userId: string,
    boardId: string,
    query: PaginationQuery,
  ): Promise<Paginated<ActivityDto>> {
    const access = await this.access.forBoard(userId, boardId);
    this.access.assert(access, 'board:read');
    return this.page({ boardId }, query);
  }

  /** `GET /cards/:cardId/activities` (board:read), newest first. */
  async listForCard(
    userId: string,
    cardId: string,
    query: PaginationQuery,
  ): Promise<Paginated<ActivityDto>> {
    const access = await this.access.forCard(userId, cardId);
    this.access.assert(access, 'board:read');
    return this.page({ cardId }, query);
  }

  /** Cursor `<createdAt>|<id>`, order (createdAt DESC, id DESC) = the table's indexes. */
  private async page(
    scope: Prisma.ActivityWhereInput,
    query: PaginationQuery,
  ): Promise<Paginated<ActivityDto>> {
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    const rows = await this.prisma.activity.findMany({
      where: {
        ...scope,
        ...(cursor && {
          OR: [
            { createdAt: { lt: cursor.date } },
            { createdAt: cursor.date, id: { lt: cursor.id } },
          ],
        }),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      select: ACTIVITY_SELECT,
    });
    return toPage(rows, query.limit, (row) => ({ date: row.createdAt, id: row.id }), toActivityDto);
  }

  private async insert(
    event: BaseDomainEvent,
    boardId: string,
    activities: readonly NewActivity[],
  ): Promise<ActivityRow[]> {
    const createdAt = occurredAt(event);
    const create = (withCard: boolean) =>
      this.prisma.activity.createManyAndReturn({
        data: activities.map((activity) => ({
          workspaceId: event.workspaceId,
          boardId,
          cardId: withCard ? activity.cardId : null,
          actorId: event.actorId,
          type: activity.type,
          data: activity.data satisfies Prisma.InputJsonObject,
          createdAt,
        })),
        select: ACTIVITY_SELECT,
      });

    try {
      return await create(true);
    } catch (error) {
      if (!isForeignKeyViolation(error)) {
        throw error;
      }
    }
    if (activities.some((activity) => activity.cardId !== null)) {
      try {
        return await create(false);
      } catch (error) {
        if (!isForeignKeyViolation(error)) {
          throw error;
        }
      }
    }
    this.logger.warn(
      `Activity skipped: board ${boardId} or the actor no longer exists eventId=${event.eventId}`,
    );
    return [];
  }
}
