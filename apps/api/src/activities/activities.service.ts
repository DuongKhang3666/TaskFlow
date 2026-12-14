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

/** Prisma `P2003`: a referenced row (card, actor, board) was deleted after the event was emitted. */
function isForeignKeyViolation(error: unknown): error is Error & { meta?: unknown } {
  return (
    error instanceof Error &&
    error.name === 'PrismaClientKnownRequestError' &&
    (error as { code?: unknown }).code === 'P2003'
  );
}

/** Which reference of the row a P2003 is about; `unknown` when the driver did not say. */
export type ViolatedReference = 'card' | 'actor' | 'board' | 'unknown';

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

/**
 * Reads the violated constraint from the error. With `@prisma/adapter-pg` it is
 * `meta.driverAdapterError.cause.constraint` = `{ index: 'activities_actor_id_fkey' }` (or
 * `{ fields: ['actor_id'] }`); the legacy engine reported `meta.field_name`.
 */
export function violatedReference(error: Error & { meta?: unknown }): ViolatedReference {
  const meta = asRecord(error.meta);
  const cause = asRecord(asRecord(meta?.driverAdapterError)?.cause);
  const constraint = asRecord(cause?.constraint);
  const fields = Array.isArray(constraint?.fields) ? constraint.fields : [];
  const hint = [constraint?.index, ...fields, meta?.field_name]
    .filter((part): part is string => typeof part === 'string')
    .join(' ');
  if (hint.includes('card_id')) {
    return 'card';
  }
  if (hint.includes('actor_id')) {
    return 'actor';
  }
  if (hint.includes('board_id') || hint.includes('workspace_id')) {
    return 'board';
  }
  return 'unknown';
}

/** References set to null on retry, as the `SetNull` FKs would have done. */
export interface Dropped {
  card: boolean;
  actor: boolean;
}

/**
 * Next insert attempt after a P2003, or null to give up (the board or workspace is gone, its
 * rows would have been cascaded away anyway). When the driver does not name the constraint,
 * the card is dropped first, then the actor.
 */
export function nextFallback(
  violated: ViolatedReference,
  dropped: Dropped,
  droppable: Dropped,
): Dropped | null {
  if (violated === 'board') {
    return null;
  }
  if ((violated === 'card' || violated === 'unknown') && droppable.card && !dropped.card) {
    return { ...dropped, card: true };
  }
  if ((violated === 'actor' || violated === 'unknown') && droppable.actor && !dropped.actor) {
    return { ...dropped, actor: true };
  }
  return null;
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
   * removed a referenced row): a deleted card or actor keeps the row with `cardId` / `actorId` =
   * null, exactly what the `SetNull` FKs would have done had the insert come first; a deleted
   * board drops the rows (they would have been cascaded away anyway).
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
    const create = (dropped: Dropped) =>
      this.prisma.activity.createManyAndReturn({
        data: activities.map((activity) => ({
          workspaceId: event.workspaceId,
          boardId,
          cardId: dropped.card ? null : activity.cardId,
          actorId: dropped.actor ? null : event.actorId,
          type: activity.type,
          data: activity.data satisfies Prisma.InputJsonObject,
          createdAt,
        })),
        select: ACTIVITY_SELECT,
      });
    const droppable: Dropped = {
      card: activities.some((activity) => activity.cardId !== null),
      actor: event.actorId !== null,
    };

    // At most three attempts: each retry drops one more reference, never the same one twice.
    let dropped: Dropped = { card: false, actor: false };
    for (;;) {
      try {
        return await create(dropped);
      } catch (error) {
        if (!isForeignKeyViolation(error)) {
          throw error;
        }
        const next = nextFallback(violatedReference(error), dropped, droppable);
        if (!next) {
          break;
        }
        dropped = next;
      }
    }
    this.logger.warn(
      `Activity skipped: board ${boardId} or its workspace no longer exists eventId=${event.eventId}`,
    );
    return [];
  }
}
