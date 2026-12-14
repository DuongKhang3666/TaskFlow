import { randomUUID } from 'node:crypto';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { AppConfig } from '../config/app-config';
import { DOMAIN_EVENTS, type DomainEventPayloads } from '../events/domain-events';
import { DomainEvents } from '../events/domain-events.service';
import { PrismaService } from '../prisma/prisma.service';

/** One card claimed by the UPDATE ... RETURNING of `runOnce`, joined with its board. */
interface ClaimedCardRow {
  id: string;
  title: string;
  boardId: string;
  listId: string;
  createdById: string | null;
  dueAt: Date | string;
  boardTitle: string;
  workspaceId: string;
  assigneeIds: string[];
}

/**
 * Delay of the first pass after boot, so cards that entered the window while the API was down
 * (deploy, restart) are reminded right away instead of one full interval later.
 */
export const DUE_SOON_FIRST_RUN_DELAY_MS = 5_000;

/**
 * US-NOTI-03: shortly after boot, then every DUE_SOON_CHECK_INTERVAL_MS, cards due within DUE_SOON_WINDOW_HOURS that are
 * not completed and not reminded yet are CLAIMED atomically (`due_reminder_sent_at = now()` in a
 * single UPDATE ... RETURNING), then one `card.due_soon` per claimed card is emitted and awaited;
 * NotificationsListener creates the CARD_DUE_SOON rows.
 *
 * Exactly-once per due date: two concurrent runs cannot claim the same row (the second UPDATE
 * re-checks `due_reminder_sent_at IS NULL` after the first one's row lock is released), and a
 * changed `dueAt` resets the column (CardsService, US-CARD-02 AC3). Delivery is at-most-once: if
 * the notification insert fails after the claim, the error is logged and the reminder is not
 * retried.
 *
 * Scheduled passes (boot pass and interval ticks) never overlap inside one process: a pass that
 * comes due while the previous one is still running is skipped. Across processes the atomic
 * claim above is what prevents duplicates.
 */
@Injectable()
export class DueSoonScheduler implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(DueSoonScheduler.name);
  private timer: NodeJS.Timeout | null = null;
  private firstRun: NodeJS.Timeout | null = null;
  private inFlight: Promise<number> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: DomainEvents,
    private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => this.tick(), this.config.env.DUE_SOON_CHECK_INTERVAL_MS);
    // Never keeps the process alive on its own (tests, graceful shutdown).
    this.timer.unref();
    // Not under NODE_ENV=test: integration tests drive `runOnce()` and assert what it claimed.
    if (this.config.env.NODE_ENV !== 'test') {
      this.firstRun = setTimeout(() => {
        this.firstRun = null;
        this.tick();
      }, DUE_SOON_FIRST_RUN_DELAY_MS);
      this.firstRun.unref();
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.firstRun) {
      clearTimeout(this.firstRun);
      this.firstRun = null;
    }
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    await this.inFlight;
  }

  /**
   * One pass; resolves after every notification of the pass was written. Returns the number of
   * cards claimed. Public for tests (spec 11.3: running it twice creates no duplicates).
   */
  async runOnce(): Promise<number> {
    const hours = this.config.env.DUE_SOON_WINDOW_HOURS;
    const claimed = await this.prisma.$queryRaw<ClaimedCardRow[]>`
      WITH claimed AS (
        UPDATE cards
        SET due_reminder_sent_at = now()
        WHERE due_at BETWEEN now() AND now() + make_interval(hours => ${hours}::int)
          AND completed_at IS NULL
          AND due_reminder_sent_at IS NULL
        RETURNING id, title, board_id, list_id, created_by_id, due_at
      )
      SELECT c.id::text AS "id", c.title AS "title", c.board_id::text AS "boardId",
             c.list_id::text AS "listId", c.created_by_id::text AS "createdById",
             c.due_at AS "dueAt", b.title AS "boardTitle", b.workspace_id::text AS "workspaceId",
             COALESCE(
               array_agg(ca.user_id::text ORDER BY ca.assigned_at, ca.user_id)
                 FILTER (WHERE ca.user_id IS NOT NULL),
               '{}'::text[]
             ) AS "assigneeIds"
      FROM claimed c
      JOIN boards b ON b.id = c.board_id
      LEFT JOIN card_assignees ca ON ca.card_id = c.id
      GROUP BY c.id, c.title, c.board_id, c.list_id, c.created_by_id, c.due_at, b.title,
               b.workspace_id`;

    await Promise.all(claimed.map((row) => this.emitDueSoon(toDueSoonEvent(row))));
    if (claimed.length > 0) {
      this.logger.log(`Due-soon reminders claimed cards=${claimed.length}`);
    }
    return claimed.length;
  }

  /** Boot pass and interval callback: skipped while the previous pass is still running. */
  private tick(): void {
    if (this.inFlight) {
      return;
    }
    this.inFlight = this.runOnce()
      .catch((error: unknown) => {
        this.logger.error(
          'Due-soon check failed',
          error instanceof Error ? error.stack : String(error),
        );
        return 0;
      })
      .finally(() => {
        this.inFlight = null;
      });
  }

  /** `emitAsync` so `runOnce` resolves after the (async, promisified) listeners finished. */
  private emitDueSoon(payload: DomainEventPayloads['card.due_soon']): Promise<unknown[]> {
    return this.events.emitAsync(DOMAIN_EVENTS.CARD_DUE_SOON, payload);
  }
}

export function toDueSoonEvent(row: ClaimedCardRow): DomainEventPayloads['card.due_soon'] {
  return {
    eventId: randomUUID(),
    actorId: null,
    clientMutationId: null,
    workspaceId: row.workspaceId,
    boardId: row.boardId,
    occurredAt: new Date().toISOString(),
    card: {
      id: row.id,
      title: row.title,
      listId: row.listId,
      createdById: row.createdById,
      assigneeIds: row.assigneeIds,
      dueAt: new Date(row.dueAt).toISOString(),
    },
    board: { id: row.boardId, title: row.boardTitle },
  };
}
