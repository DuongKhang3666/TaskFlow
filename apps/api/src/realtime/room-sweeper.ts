import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { AppConfig } from '../config/app-config';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from './realtime.gateway';

export const ROOM_SWEEP_INTERVAL_MS = Symbol('ROOM_SWEEP_INTERVAL_MS');
export const DEFAULT_ROOM_SWEEP_INTERVAL_MS = 45_000;

/**
 * Repairs what a lost Redis message leaves behind when several API instances run (ADR-30). Pub/sub
 * has no delivery guarantee: a revocation published during an outage never reaches the other
 * instances, and their sockets of the removed member would stay in the board rooms for ever.
 *
 * Every interval each instance asks the database (one query) which of its own viewers are still
 * members, and takes the others out of the rooms. So a removed member receives board events for at
 * most one interval more. The same timer recounts presence, which drops the viewers of a crashed
 * instance and corrects lists that arrived out of order.
 *
 * Without `REDIS_URL` there is one instance, no message to lose and no timer.
 */
@Injectable()
export class RoomSweeper implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(RoomSweeper.name);
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | null = null;
  private closed = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: RealtimeGateway,
    private readonly config: AppConfig,
    @Inject(ROOM_SWEEP_INTERVAL_MS) private readonly intervalMs: number,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.env.REDIS_URL === undefined) {
      return;
    }
    this.timer = setInterval(() => void this.runOnce(), this.intervalMs);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    this.closed = true;
    clearInterval(this.timer);
  }

  /** One sweep; joins the one that is still running instead of overlapping it. Never rejects. */
  runOnce(): Promise<void> {
    this.running ??= this.sweep().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async sweep(): Promise<void> {
    try {
      await this.revokeFormerMembers();
    } catch (error) {
      if (!this.closed) {
        // Name only: the message of a database error can contain the values of the query.
        this.logger.error(`Room sweep failed error=${error instanceof Error ? error.name : '-'}`);
      }
    }
    if (!this.closed) {
      this.gateway.recountPresence();
    }
  }

  private async revokeFormerMembers(): Promise<void> {
    // Read before the query: whoever is in a room now was a member when they joined.
    const viewers = this.gateway.localViewers();
    if (viewers.length === 0) {
      return;
    }
    const members = await this.prisma.workspaceMember.findMany({
      where: {
        workspaceId: { in: [...new Set(viewers.map((viewer) => viewer.workspaceId))] },
        userId: { in: [...new Set(viewers.map((viewer) => viewer.userId))] },
      },
      select: { workspaceId: true, userId: true },
    });
    if (this.closed) {
      return;
    }
    const current = new Set(members.map(pairKey));
    const former = viewers.filter((viewer) => !current.has(pairKey(viewer)));
    for (const viewer of former) {
      this.gateway.revokeMemberHere({ ...viewer, boardIds: [] });
    }
    if (former.length > 0) {
      this.logger.warn(`Room sweep revoked ${former.length} viewer(s) missed by a revocation`);
    }
  }
}

function pairKey({ workspaceId, userId }: { workspaceId: string; userId: string }): string {
  return `${workspaceId}:${userId}`;
}
