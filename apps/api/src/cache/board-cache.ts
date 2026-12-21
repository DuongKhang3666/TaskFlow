import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { Redis } from 'ioredis';
import { AppConfig } from '../config/app-config';
import { type BaseDomainEvent, DOMAIN_EVENTS, type DomainEventName } from '../events/domain-events';
import { redisErrorCode } from './redis-client';

/** `Redis | null`: null without `REDIS_URL`, then nothing is cached and nothing connects. */
export const CACHE_REDIS = Symbol('CACHE_REDIS');

export const BOARD_CACHE = {
  /** Lifetime of a cached board: also the longest a renamed user keeps their old name in it. */
  ttlSeconds: 60,
  /** Version counters must outlive every entry that names them; refreshed by each bump. */
  versionTtlSeconds: 24 * 60 * 60,
  /** Redis answers in ~1 ms; above this the request goes on without it. */
  commandTimeoutMs: 250,
  /** A board that took longer than this to load is not stored (see `bypassAfterLostBump`). */
  maxLoadMs: 5_000,
  /** Pause after a failed read, so a hanging Redis does not slow down every request. */
  readFailurePauseMs: 5_000,
} as const;

/**
 * Events that carry a `boardId` but change nothing in the board detail: they are consequences of
 * another event (which already bumped the version) or reminders.
 */
const IRRELEVANT_EVENTS: ReadonlySet<DomainEventName> = new Set([
  DOMAIN_EVENTS.ACTIVITY_CREATED,
  DOMAIN_EVENTS.NOTIFICATION_CREATED,
  DOMAIN_EVENTS.CARD_DUE_SOON,
]);

/** Events that change `members` of every board of the workspace. */
const MEMBERSHIP_EVENTS: ReadonlySet<DomainEventName> = new Set([
  DOMAIN_EVENTS.WORKSPACE_MEMBER_ADDED,
  DOMAIN_EVENTS.WORKSPACE_MEMBER_ROLE_CHANGED,
  DOMAIN_EVENTS.WORKSPACE_MEMBER_REMOVED,
  DOMAIN_EVENTS.WORKSPACE_OWNERSHIP_TRANSFERRED,
]);

export interface BoardScope {
  boardId: string;
  workspaceId: string;
}

const boardVersionKey = (boardId: string) => `taskflow:board:${boardId}:version`;
const workspaceVersionKey = (workspaceId: string) => `taskflow:workspace:${workspaceId}:version`;

/**
 * Optional Redis cache of the shared part of `GET /boards/:boardId` (ADR-31). Access and `myRole`
 * are never cached: BoardsService checks them against the database on every request.
 *
 * **Key.** `...board:{id}:{boardVersion}.{workspaceVersion}`. A change does not delete anything, it
 * increments a version, so the old entry is simply never asked for again. Members belong to the
 * workspace: one increment of its version covers all of its boards, including one created at the
 * same moment, without a query.
 *
 * **A slow reader cannot store old data under a new version.** The versions are read BEFORE the
 * database query. When a change commits in between, the reader stores its result under the version
 * that was just retired.
 *
 * **Read-your-writes.** Services emit their domain event after the commit and before they return.
 * The listener below is synchronous (unlike `@OnEvent(..., { async: true })`), so the increment is
 * already sent when `emit()` returns, and CacheConsistencyInterceptor holds the response of the
 * mutation until Redis confirmed it (`settled()`). Any read that starts after the response, on
 * any instance, therefore sees the new version. The socket broadcast is sent after the increment
 * too: a client that refetches because of an event cannot be served the old board by this
 * instance, whose commands travel on one ordered connection.
 *
 * **Lost increments.** If Redis does not confirm one, an old entry might still be served. This
 * instance then ignores the cache until every entry written before that has expired
 * (`bypassAfterLostBump`). Other instances, or a process killed between commit and increment, are
 * bounded by the TTL.
 *
 * Every Redis failure means "read the database": nothing here throws.
 */
@Injectable()
export class BoardCache implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(BoardCache.name);
  private readonly keyPrefix: string;
  private readonly pendingBumps = new Set<Promise<void>>();
  /** Until then the cache is neither read nor written. */
  private bypassUntil = 0;
  /** Set by the first failure, cleared by the next answer: an outage is logged once. */
  private failing = false;

  constructor(
    @Inject(CACHE_REDIS) private readonly redis: Redis | null,
    private readonly emitter: EventEmitter2,
    config: AppConfig,
  ) {
    // The release is part of the key: a new version may have changed the DTO.
    this.keyPrefix = `taskflow:${config.version}:board`;
  }

  get enabled(): boolean {
    return this.redis !== null;
  }

  /**
   * Subscribes to every event instead of a hand-written list, so an event added later is covered
   * by default. Without Redis there is no listener at all.
   */
  onModuleInit(): void {
    if (!this.redis) {
      return;
    }
    for (const name of Object.values(DOMAIN_EVENTS)) {
      if (MEMBERSHIP_EVENTS.has(name)) {
        this.emitter.on(name, (event: BaseDomainEvent) =>
          this.bump(workspaceVersionKey(event.workspaceId)),
        );
      } else if (!IRRELEVANT_EVENTS.has(name)) {
        this.emitter.on(name, (event: Pick<BaseDomainEvent, 'boardId'>) => {
          if (event.boardId !== null) {
            this.bump(boardVersionKey(event.boardId));
          }
        });
      }
    }
  }

  onApplicationShutdown(): void {
    this.redis?.disconnect();
  }

  /** The cached board, or the result of `load` (stored for the next reader). */
  async getBoard<T extends object>(scope: BoardScope, load: () => Promise<T>): Promise<T> {
    const { redis } = this;
    if (!redis || this.bypassed()) {
      return load();
    }
    const startedAt = Date.now();
    const key = await this.currentKey(redis, scope);
    if (key === null) {
      return load();
    }
    const cached = await this.read<T>(redis, key);
    if (cached !== null) {
      return cached;
    }
    const value = await load();
    if (Date.now() - startedAt <= BOARD_CACHE.maxLoadMs && !this.bypassed()) {
      // Not awaited: the caller already has its answer.
      void redis
        .set(key, JSON.stringify(value), 'EX', BOARD_CACHE.ttlSeconds)
        .catch((error: unknown) => this.pauseReads(error));
    }
    return value;
  }

  /** Resolves when every version increment sent so far was confirmed (or failed). Never rejects. */
  async settled(): Promise<void> {
    if (this.pendingBumps.size > 0) {
      await Promise.all(this.pendingBumps);
    }
  }

  // ---- internals -----------------------------------------------------------------------------

  /** Key of the board at its current versions, or null when Redis did not answer. */
  private async currentKey(redis: Redis, scope: BoardScope): Promise<string | null> {
    const keys = [boardVersionKey(scope.boardId), workspaceVersionKey(scope.workspaceId)];
    try {
      const pipeline = redis.pipeline();
      for (const key of keys) {
        seedVersion(pipeline, key);
      }
      pipeline.mget(keys);
      const versions = lastResult(await pipeline.exec());
      if (!Array.isArray(versions) || versions.some((version) => typeof version !== 'string')) {
        return null;
      }
      this.failing = false;
      return `${this.keyPrefix}:${scope.boardId}:${versions.join('.')}`;
    } catch (error) {
      this.pauseReads(error);
      return null;
    }
  }

  private async read<T extends object>(redis: Redis, key: string): Promise<T | null> {
    try {
      const raw = await redis.get(key);
      return raw === null ? null : (JSON.parse(raw) as T);
    } catch (error) {
      this.pauseReads(error);
      return null;
    }
  }

  /** Sends the increment right now; `settled()` waits for its confirmation. Never throws. */
  private bump(key: string): void {
    const { redis } = this;
    if (!redis) {
      return;
    }
    const pipeline = redis.pipeline();
    seedVersion(pipeline, key);
    pipeline.incr(key);
    pipeline.expire(key, BOARD_CACHE.versionTtlSeconds);
    const pending: Promise<void> = pipeline
      .exec()
      .then(lastResult)
      .then(
        () => undefined,
        (error: unknown) => this.bypassAfterLostBump(error),
      )
      .finally(() => this.pendingBumps.delete(pending));
    this.pendingBumps.add(pending);
  }

  private bypassed(): boolean {
    return Date.now() < this.bypassUntil;
  }

  private pauseReads(error: unknown): void {
    this.bypass(BOARD_CACHE.readFailurePauseMs, error);
  }

  /**
   * An entry with the old data can be written up to `maxLoadMs` after the change (a reader that
   * queried just before it) and then lives for the TTL.
   */
  private bypassAfterLostBump(error: unknown): void {
    this.bypass(BOARD_CACHE.ttlSeconds * 1_000 + BOARD_CACHE.maxLoadMs, error);
  }

  private bypass(durationMs: number, error: unknown): void {
    if (!this.failing) {
      this.failing = true;
      this.logger.warn(`Board cache paused code=${redisErrorCode(error)}, reading the database`);
    }
    this.bypassUntil = Math.max(this.bypassUntil, Date.now() + durationMs);
  }
}

type Pipeline = ReturnType<Redis['pipeline']>;

/**
 * A missing counter starts at the current time in ms, not at 0: after a flush or an eviction it
 * can never count back up to a version that an entry still uses.
 */
function seedVersion(pipeline: Pipeline, key: string): void {
  pipeline.set(key, Date.now(), 'EX', BOARD_CACHE.versionTtlSeconds, 'NX');
}

/** Result of the last command; throws the first error of the pipeline. */
function lastResult(results: Awaited<ReturnType<Pipeline['exec']>>): unknown {
  for (const [error] of results ?? []) {
    if (error) {
      throw error;
    }
  }
  const last = results?.at(-1);
  if (!last) {
    throw new Error('NO_REPLY');
  }
  return last[1];
}
