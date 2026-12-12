import type { Logger } from '@nestjs/common';
import {
  type BoardJoinAck,
  type BoardLeaveAck,
  boardJoinSchema,
  boardLeaveSchema,
  boardRoom,
  ErrorCode,
} from '@taskflow/shared';
import type { AccessService } from '../access/access.service';
import { AppError } from '../common/errors/app-error';
import type { BoardAccessTracker } from './board-access-tracker';
import { REALTIME_LIMITS, type RealtimeSocket } from './realtime.types';

/** The part of a socket the join/leave logic touches. */
export type JoinableSocket = Pick<
  RealtimeSocket,
  'id' | 'data' | 'rooms' | 'connected' | 'join' | 'leave'
>;

export type BoardAccessChecker = Pick<AccessService, 'forBoard' | 'assert'>;

/** Per-socket counters of the `board:join` spam guard. */
export interface JoinGuardState {
  pending: number;
  windowStartedAt: number;
  joinsInWindow: number;
}

export function createJoinGuard(now: number): JoinGuardState {
  return { pending: 0, windowStartedAt: now, joinsInWindow: 0 };
}

const BOARD_ROOM_PREFIX = boardRoom('');

function validationAck(message: string): BoardJoinAck {
  return { ok: false, error: { code: ErrorCode.VALIDATION_ERROR, message } };
}

/** Same answer for an unknown board and a board of another workspace (ADR-12). */
const NOT_FOUND_ACK: BoardJoinAck = {
  ok: false,
  error: { code: ErrorCode.NOT_FOUND, message: 'Board not found' },
};

/**
 * `board:join` / `board:leave` (spec 9.2). Never throws: every outcome is an ack.
 *
 * Join = validate `{ boardId }` -> spam guard -> `AccessService.forBoard` + `board:read` -> join
 * `board:{boardId}`. If a revocation happened while the access query was running, the check is
 * repeated (see BoardAccessTracker), so a member removed concurrently never ends up in the room.
 */
export class BoardJoinHandler {
  constructor(
    private readonly access: BoardAccessChecker,
    private readonly tracker: BoardAccessTracker,
    private readonly logger: Pick<Logger, 'warn' | 'error'>,
    private readonly now: () => number = Date.now,
  ) {}

  async join(
    socket: JoinableSocket,
    guard: JoinGuardState,
    payload: unknown,
  ): Promise<BoardJoinAck> {
    const parsed = boardJoinSchema.safeParse(payload);
    if (!parsed.success) {
      return this.reject(socket, null, validationAck('boardId must be a uuid'));
    }
    const { boardId } = parsed.data;
    const room = boardRoom(boardId);
    // Already in the room: still a member, otherwise the revocation would have removed it.
    if (socket.rooms.has(room)) {
      return { ok: true };
    }
    const spam = this.checkSpam(socket, guard);
    if (spam) {
      return this.reject(socket, boardId, spam);
    }

    guard.pending += 1;
    try {
      for (let attempt = 1; attempt <= REALTIME_LIMITS.maxJoinAttempts; attempt += 1) {
        const revision = this.tracker.revision;
        const access = await this.access.forBoard(socket.data.userId, boardId);
        this.access.assert(access, 'board:read');
        if (!socket.connected) {
          // Joining a closed socket would leave a stale entry in the adapter.
          return NOT_FOUND_ACK;
        }
        if (this.tracker.revision === revision) {
          this.tracker.rememberBoard(boardId, access.workspaceId);
          void socket.join(room);
          return { ok: true };
        }
        // Someone lost access while the query ran: its answer may be stale, check again.
      }
      return this.reject(socket, boardId, NOT_FOUND_ACK);
    } catch (error) {
      if (!(error instanceof AppError)) {
        this.logger.error(
          `board:join failed userId=${socket.data.userId} boardId=${boardId}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
      // Not a member / unknown board -> 404; unexpected failures fail closed with the same ack.
      return this.reject(socket, boardId, NOT_FOUND_ACK);
    } finally {
      guard.pending -= 1;
    }
  }

  /** Idempotent: always `{ ok: true }`, even for a room the socket is not in. */
  leave(socket: JoinableSocket, payload: unknown): BoardLeaveAck {
    const parsed = boardLeaveSchema.safeParse(payload);
    if (parsed.success) {
      void socket.leave(boardRoom(parsed.data.boardId));
    }
    return { ok: true };
  }

  private checkSpam(socket: JoinableSocket, guard: JoinGuardState): BoardJoinAck | null {
    const now = this.now();
    if (now - guard.windowStartedAt >= REALTIME_LIMITS.joinWindowMs) {
      guard.windowStartedAt = now;
      guard.joinsInWindow = 0;
    }
    guard.joinsInWindow += 1;
    if (guard.joinsInWindow > REALTIME_LIMITS.maxJoinsPerWindow) {
      return validationAck('Too many board:join requests');
    }
    if (guard.pending >= REALTIME_LIMITS.maxPendingJoinsPerSocket) {
      return validationAck('Too many board:join requests in progress');
    }
    let boardRooms = 0;
    for (const name of socket.rooms) {
      if (name.startsWith(BOARD_ROOM_PREFIX)) {
        boardRooms += 1;
      }
    }
    if (boardRooms >= REALTIME_LIMITS.maxBoardRoomsPerSocket) {
      return validationAck('Too many boards joined on this connection');
    }
    return null;
  }

  private reject(socket: JoinableSocket, boardId: string | null, ack: BoardJoinAck): BoardJoinAck {
    if (!ack.ok) {
      this.logger.warn(
        `board:join rejected userId=${socket.data.userId} socketId=${socket.id} ` +
          `boardId=${boardId ?? '(invalid)'} code=${ack.error.code}`,
      );
    }
    return ack;
  }
}
