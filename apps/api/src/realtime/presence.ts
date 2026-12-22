import type { Logger } from '@nestjs/common';

export const PRESENCE = {
  /** Joins and leaves of one board within this window become one event. */
  debounceMs: 100,
  /** After a failed cluster-wide count (Redis outage): next attempt while viewers remain. */
  retryMs: 5_000,
} as const;

/** What presence needs from the socket layer (implemented by RealtimeGateway). */
export interface PresenceIo {
  /** User id of every socket in the board room: of all instances, or of this one only. */
  viewersOf(boardId: string, scope: 'cluster' | 'local'): Promise<string[]>;
  /** Sends `presence:updated` to the board room, of all instances or of this one only. */
  publish(boardId: string, userIds: string[], scope: 'cluster' | 'local'): void;
}

interface ScheduledRun {
  timer: NodeJS.Timeout;
  at: number;
}

/**
 * "Who is looking at this board" (US-RT-05, ADR-29). There is no presence state to clean up: the
 * answer is recomputed from the sockets that are in the room after something changed.
 *
 * - The first change of a board starts a short timer and later ones join it, so a burst (everyone
 *   reconnecting after a deploy) costs one count and one event.
 * - The event goes to the board room only, so only members with the board open receive it. A
 *   removed member left the room before the count (US-RT-04) and is not listed either.
 * - Counts of the same board never overlap, otherwise an older list could arrive last.
 * - An empty room is never emitted to: nobody would receive it.
 */
export class PresencePublisher {
  private readonly scheduled = new Map<string, ScheduledRun>();
  private readonly running = new Set<string>();
  private closed = false;

  constructor(
    private readonly io: PresenceIo,
    private readonly logger: Pick<Logger, 'debug' | 'error'>,
  ) {}

  /** Somebody joined or left the board: publish the new list shortly. */
  schedule(boardId: string, delayMs: number = PRESENCE.debounceMs): void {
    if (this.closed) {
      return;
    }
    const at = Date.now() + delayMs;
    const existing = this.scheduled.get(boardId);
    if (existing) {
      if (existing.at <= at) {
        return;
      }
      clearTimeout(existing.timer); // a slow retry must not delay a real change
    }
    const timer = setTimeout(() => {
      this.scheduled.delete(boardId);
      void this.run(boardId);
    }, delayMs);
    timer.unref();
    this.scheduled.set(boardId, { timer, at });
  }

  /** Shutdown: every socket is about to leave, which must not trigger anything any more. */
  close(): void {
    this.closed = true;
    for (const { timer } of this.scheduled.values()) {
      clearTimeout(timer);
    }
    this.scheduled.clear();
  }

  /** Never rejects. */
  private async run(boardId: string): Promise<void> {
    if (this.running.has(boardId)) {
      this.schedule(boardId);
      return;
    }
    this.running.add(boardId);
    try {
      await this.countAndPublish(boardId, 'cluster');
    } catch (error) {
      // Other instances cannot be asked right now. This instance still knows its own viewers.
      this.logger.debug(`Presence count failed boardId=${boardId}: ${String(error)}`);
      await this.publishLocally(boardId);
    } finally {
      this.running.delete(boardId);
    }
  }

  private async publishLocally(boardId: string): Promise<void> {
    try {
      if (await this.countAndPublish(boardId, 'local')) {
        this.schedule(boardId, PRESENCE.retryMs);
      }
    } catch (error) {
      this.logger.error(
        `Presence update failed boardId=${boardId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  /** False when nobody is in the room. */
  private async countAndPublish(boardId: string, scope: 'cluster' | 'local'): Promise<boolean> {
    const viewers = await this.io.viewersOf(boardId, scope);
    if (this.closed || viewers.length === 0) {
      return false;
    }
    this.io.publish(boardId, [...new Set(viewers)].sort(), scope);
    return true;
  }
}
