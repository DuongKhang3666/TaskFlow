import type { Logger } from '@nestjs/common';
import {
  type BoardJoinAck,
  type BoardLeaveAck,
  boardJoinSchema,
  boardLeaveSchema,
  boardRoom,
  ErrorCode,
  type SocketAckError,
} from '@taskflow/shared';
import type { AccessService } from '../access/access.service';
import { AppError } from '../common/errors/app-error';
import type { BoardAccessTracker } from './board-access-tracker';
import { REALTIME_LIMITS, type RealtimeSocket } from './realtime.types';

/** The part of a socket the join/leave logic touches. */
export type JoinableSocket = Pick<
  RealtimeSocket,
  'id' | 'data' | 'rooms' | 'connected' | 'join' | 'leave' | 'disconnect'
>;

export type BoardAccessChecker = Pick<AccessService, 'forBoard' | 'assert'>;

/** Per-socket counters of the `board:join` spam guard. */
export interface JoinGuardState {
  pending: number;
  windowStartedAt: number;
  /** Every `board:join` packet of the current window, valid or not. */
  joinsInWindow: number;
  /** A RATE_LIMITED rejection was already logged in the current window. */
  rateLimitLogged: boolean;
}

export function createJoinGuard(now: number): JoinGuardState {
  return { pending: 0, windowStartedAt: now, joinsInWindow: 0, rateLimitLogged: false };
}

const BOARD_ROOM_PREFIX = boardRoom('');

function errorAck(code: SocketAckError['error']['code'], message: string): SocketAckError {
  return { ok: false, error: { code, message } };
}

/**
 * Same answer for an unknown board, a board of another workspace and a missing permission
 * (ADR-12): every AppError of the access check maps to it, so the ack is no membership oracle.
 */
const NOT_FOUND_ACK = errorAck(ErrorCode.NOT_FOUND, 'Board not found');

/**
 * Only reachable after the access check passed or failed unexpectedly (never for a non-member),
 * so it reveals nothing about membership. The client may simply retry.
 */
const INTERNAL_ERROR_ACK = errorAck(ErrorCode.INTERNAL_ERROR, 'Could not join the board, retry');

/**
 * `board:join` / `board:leave` (spec 9.2). Never throws: every outcome is an ack.
 *
 * Join = count the packet in the rate window -> validate `{ boardId }` -> capacity guard ->
 * `AccessService.forBoard` + `board:read` -> join `board:{boardId}`. If a revocation that may
 * concern this user happened while the access query was running, the check is repeated (see
 * BoardAccessTracker), so a member removed concurrently never ends up in the room.
 *
 * Ack codes: VALIDATION_ERROR (bad payload), RATE_LIMITED (spam guard), NOT_FOUND (every
 * AppError), INTERNAL_ERROR (unexpected failure, or access kept changing during every re-check).
 */
export class BoardJoinHandler {
  constructor(
    private readonly access: BoardAccessChecker,
    private readonly tracker: BoardAccessTracker,
    private readonly logger: Pick<Logger, 'warn' | 'error'>,
    private readonly now: () => number = Date.now,
    /** Called for every successful join, also when the socket was in the room already. */
    private readonly onJoined: (boardId: string) => void = () => undefined,
  ) {}

  async join(
    socket: JoinableSocket,
    guard: JoinGuardState,
    payload: unknown,
  ): Promise<BoardJoinAck> {
    // Counted before validation: invalid packets cost a log line too.
    const limited = this.countPacket(socket, guard);
    if (limited) {
      return limited;
    }
    const parsed = boardJoinSchema.safeParse(payload);
    if (!parsed.success) {
      return this.reject(
        socket,
        guard,
        null,
        errorAck(ErrorCode.VALIDATION_ERROR, 'boardId must be a uuid'),
      );
    }
    const { boardId } = parsed.data;
    const room = boardRoom(boardId);
    // Already in the room: still a member, otherwise the revocation would have removed it.
    if (socket.rooms.has(room)) {
      this.onJoined(boardId);
      return { ok: true };
    }
    const busy = this.checkCapacity(socket, guard);
    if (busy) {
      return this.reject(socket, guard, boardId, busy);
    }

    const { userId } = socket.data;
    guard.pending += 1;
    try {
      for (let attempt = 1; attempt <= REALTIME_LIMITS.maxJoinAttempts; attempt += 1) {
        const check = this.tracker.beginCheck(userId);
        try {
          const access = await this.access.forBoard(userId, boardId);
          this.access.assert(access, 'board:read');
          if (!socket.connected) {
            // Joining a closed socket would leave a stale entry in the adapter; nobody gets the ack.
            return NOT_FOUND_ACK;
          }
          if (!this.tracker.isStale(check)) {
            this.tracker.rememberBoard(boardId, access.workspaceId);
            void socket.join(room);
            this.onJoined(boardId);
            return { ok: true };
          }
          // This user (or a board / workspace) lost access while the query ran: check again.
        } finally {
          this.tracker.endCheck(check);
        }
      }
      return this.reject(socket, guard, boardId, INTERNAL_ERROR_ACK);
    } catch (error) {
      if (error instanceof AppError) {
        // Not a member / unknown board / no permission -> one indistinguishable 404.
        return this.reject(socket, guard, boardId, NOT_FOUND_ACK);
      }
      this.logger.error(
        `board:join failed userId=${userId} socketId=${socket.id} boardId=${boardId}`,
        error instanceof Error ? error.stack : String(error),
      );
      return INTERNAL_ERROR_ACK;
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

  /** Counts every packet; RATE_LIMITED above the window limit, disconnect far above it. */
  private countPacket(socket: JoinableSocket, guard: JoinGuardState): SocketAckError | null {
    const now = this.now();
    if (now - guard.windowStartedAt >= REALTIME_LIMITS.joinWindowMs) {
      guard.windowStartedAt = now;
      guard.joinsInWindow = 0;
      guard.rateLimitLogged = false;
    }
    guard.joinsInWindow += 1;
    if (guard.joinsInWindow <= REALTIME_LIMITS.maxJoinsPerWindow) {
      return null;
    }
    const ack = errorAck(ErrorCode.RATE_LIMITED, 'Too many board:join requests');
    if (guard.joinsInWindow > REALTIME_LIMITS.disconnectAfterJoinsPerWindow) {
      if (socket.connected) {
        this.logger.warn(
          `board:join flood, disconnecting userId=${socket.data.userId} socketId=${socket.id} ` +
            `joinsInWindow=${guard.joinsInWindow}`,
        );
        socket.disconnect(true);
      }
      return ack;
    }
    return this.reject(socket, guard, null, ack);
  }

  private checkCapacity(socket: JoinableSocket, guard: JoinGuardState): SocketAckError | null {
    if (guard.pending >= REALTIME_LIMITS.maxPendingJoinsPerSocket) {
      return errorAck(ErrorCode.RATE_LIMITED, 'Too many board:join requests in progress');
    }
    let boardRooms = 0;
    for (const name of socket.rooms) {
      if (name.startsWith(BOARD_ROOM_PREFIX)) {
        boardRooms += 1;
      }
    }
    if (boardRooms >= REALTIME_LIMITS.maxBoardRoomsPerSocket) {
      return errorAck(ErrorCode.RATE_LIMITED, 'Too many boards joined on this connection');
    }
    return null;
  }

  /** Logs the rejection (RATE_LIMITED at most once per window per socket) and returns the ack. */
  private reject(
    socket: JoinableSocket,
    guard: JoinGuardState,
    boardId: string | null,
    ack: SocketAckError,
  ): SocketAckError {
    const { code } = ack.error;
    if (code === ErrorCode.RATE_LIMITED) {
      if (guard.rateLimitLogged) {
        return ack;
      }
      guard.rateLimitLogged = true;
    }
    this.logger.warn(
      `board:join rejected userId=${socket.data.userId} socketId=${socket.id} ` +
        `boardId=${boardId ?? '-'} code=${code}`,
    );
    return ack;
  }
}
