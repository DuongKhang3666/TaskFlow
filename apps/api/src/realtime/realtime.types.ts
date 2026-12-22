import type { ClientToServerEvents, ServerToClientEvents, SocketData } from '@taskflow/shared';
import type { Server, Socket } from 'socket.io';

/**
 * Server-to-server events, only used with the Redis adapter (`REDIS_URL`, ADR-30). Every instance
 * keeps its own BoardAccessTracker and its own sockets, so a revocation is repeated on each one.
 */
export interface InterServerEvents {
  'access:member_revoked': (payload: MemberRevocation) => void;
  'access:boards_closed': (payload: { boardIds: readonly string[] }) => void;
  'access:workspace_closed': (payload: WorkspaceBoards) => void;
}

export interface WorkspaceBoards {
  workspaceId: string;
  boardIds: readonly string[];
}

/** A user of this instance with at least one board of the workspace open. */
export interface LocalViewer {
  userId: string;
  workspaceId: string;
}

export interface MemberRevocation extends WorkspaceBoards {
  userId: string;
}

export type RealtimeServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

export type RealtimeSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

/**
 * Hard caps against `board:join` spam. A tab normally has one board open (the client re-joins
 * every open board after a reconnect), so these are far above real use.
 */
const MAX_JOINS_PER_WINDOW = 60;

export const REALTIME_LIMITS = {
  /** Board rooms one socket may be in at the same time. */
  maxBoardRoomsPerSocket: 20,
  /** `board:join` requests of one socket waiting for their access check. */
  maxPendingJoinsPerSocket: 5,
  /**
   * `board:join` packets of one socket per window, valid or not (each one may cost a DB query
   * and a log line). Above it every join is answered RATE_LIMITED until the window ends.
   */
  maxJoinsPerWindow: MAX_JOINS_PER_WINDOW,
  /** Packets per window after which the socket is disconnected (a client ignoring RATE_LIMITED). */
  disconnectAfterJoinsPerWindow: MAX_JOINS_PER_WINDOW * 10,
  joinWindowMs: 60_000,
  /** Access re-checks when a revocation happened while a join was waiting (see BoardAccessTracker). */
  maxJoinAttempts: 3,
  /** Largest packet a client may send (clients only send `{ boardId }`). */
  maxHttpBufferSize: 16_384,
  /** Longest accepted handshake token; a real access token is ~250 characters. */
  maxTokenLength: 4_096,
} as const;
