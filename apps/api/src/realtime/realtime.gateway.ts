import { randomUUID } from 'node:crypto';
import { Logger, type OnModuleDestroy } from '@nestjs/common';
import {
  type OnGatewayConnection,
  type OnGatewayInit,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import {
  type BoardJoinAck,
  type BoardLeaveAck,
  boardRoom,
  SOCKET_EVENTS,
  SOCKET_PATH,
  type ServerToClientEventName,
  type ServerToClientPayloads,
  type SocketEnvelope,
  userRoom,
} from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import { AccessTokenService } from '../auth/access-token.service';
import { AppConfig } from '../config/app-config';
import { BoardAccessTracker } from './board-access-tracker';
import { BoardJoinHandler, createJoinGuard } from './board-join.handler';
import { RealtimeBroadcaster } from './realtime-broadcaster';
import { PresencePublisher } from './presence';
import {
  type InterServerEvents,
  type LocalViewer,
  type MemberRevocation,
  REALTIME_LIMITS,
  type RealtimeServer,
  type RealtimeSocket,
  type WorkspaceBoards,
} from './realtime.types';
import { createSocketAuthMiddleware } from './socket-auth.middleware';

const BOARD_ROOM_PREFIX = boardRoom('');

/**
 * Socket.IO gateway (spec 9): default namespace on the HTTP server, path `/socket.io`.
 *
 * - Handshake: `io.use` verifies `auth.token` (socket-auth.middleware.ts); `socket.data.userId`
 *   is set and the socket joins `user:{userId}`.
 * - `board:join` / `board:leave` with acks (board-join.handler.ts). Clients never mutate data
 *   through the socket (ADR-10).
 * - Broadcasting is driven by RealtimeListener through the RealtimeBroadcaster methods.
 * - `presence:updated` (US-RT-05) after a join and whenever a socket leaves a board room, whatever
 *   the reason: `board:leave`, disconnect, revocation (presence.ts).
 *
 * Several instances (`REDIS_URL`, ADR-30): the Redis adapter carries the broadcasts. Revocations
 * do NOT use the cluster-wide `socketsLeave` of the adapter, because it also makes this instance's
 * own sockets wait for a Redis round trip, and until then they would still receive broadcasts.
 * Instead each instance revokes its own sockets synchronously and tells the others to do the same;
 * that message uses the same Redis connection as the broadcasts, so the order is kept.
 * A message lost while Redis is down is made up for by RoomSweeper.
 *
 * CORS (spec 10.1 S7) comes from RealtimeIoAdapter once `configureApp` installs it; without it the
 * server sends no CORS headers, i.e. same-origin only (the production setup behind Caddy, ADR-05).
 */
@WebSocketGateway({
  path: SOCKET_PATH,
  serveClient: false,
  maxHttpBufferSize: REALTIME_LIMITS.maxHttpBufferSize,
})
export class RealtimeGateway
  extends RealtimeBroadcaster
  implements OnGatewayInit<RealtimeServer>, OnGatewayConnection<RealtimeSocket>, OnModuleDestroy
{
  private readonly logger = new Logger(RealtimeGateway.name);
  private readonly joins: BoardJoinHandler;
  private readonly presence: PresencePublisher;
  /** Other API instances may exist. */
  private readonly clustered: boolean;

  @WebSocketServer()
  server!: RealtimeServer;

  constructor(
    private readonly tokens: AccessTokenService,
    access: AccessService,
    private readonly tracker: BoardAccessTracker,
    config: AppConfig,
  ) {
    super();
    this.clustered = config.env.REDIS_URL !== undefined;
    this.presence = new PresencePublisher(
      {
        viewersOf: (boardId, scope) => this.viewersOf(boardId, scope),
        publish: (boardId, userIds, scope) => this.publishPresence(boardId, userIds, scope),
      },
      this.logger,
    );
    this.joins = new BoardJoinHandler(access, tracker, this.logger, Date.now, (boardId) =>
      this.presence.schedule(boardId),
    );
  }

  afterInit(server: RealtimeServer): void {
    server.use(createSocketAuthMiddleware(this.tokens, this.logger));
    // Emitted for every way out of a room, after the socket is gone from it.
    server.of('/').adapter.on('leave-room', (room: string) => {
      for (const boardId of boardIdsOf([room])) {
        this.presence.schedule(boardId);
      }
    });
    server.on('access:member_revoked', (payload) => this.revokeMemberHere(payload));
    server.on('access:boards_closed', ({ boardIds }) => this.closeBoardsHere(boardIds));
    server.on('access:workspace_closed', (payload) => this.closeWorkspaceHere(payload));
  }

  /** Runs before Nest closes the sockets, which would otherwise look like everyone leaving. */
  onModuleDestroy(): void {
    this.presence.close();
  }

  handleConnection(socket: RealtimeSocket): void {
    const { userId } = socket.data;
    void socket.join(userRoom(userId));
    this.logger.log(`Socket connected userId=${userId} socketId=${socket.id}`);

    const guard = createJoinGuard(Date.now());
    socket.on(SOCKET_EVENTS.BOARD_JOIN, (...args: unknown[]) => {
      const { payload, ack } = splitAckArgs(args);
      void this.joins.join(socket, guard, payload).then((response) => ack?.(response));
    });
    socket.on(SOCKET_EVENTS.BOARD_LEAVE, (...args: unknown[]) => {
      const { payload, ack } = splitAckArgs(args);
      ack?.(this.joins.leave(socket, payload));
    });
    socket.on('disconnect', (reason) => {
      this.logger.log(
        `Socket disconnected userId=${userId} socketId=${socket.id} reason=${reason}`,
      );
    });
  }

  // ---- RealtimeBroadcaster -------------------------------------------------------------------

  toBoard<K extends ServerToClientEventName>(
    boardId: string,
    event: K,
    envelope: SocketEnvelope<ServerToClientPayloads[K]>,
  ): void {
    this.emit(boardRoom(boardId), event, envelope);
  }

  toUser<K extends ServerToClientEventName>(
    userId: string,
    event: K,
    envelope: SocketEnvelope<ServerToClientPayloads[K]>,
  ): void {
    this.emit(userRoom(userId), event, envelope);
  }

  revokeWorkspace(userId: string, workspaceId: string, boardIds: readonly string[]): void {
    const payload: MemberRevocation = { userId, workspaceId, boardIds };
    this.revokeMemberHere(payload);
    this.tellOtherInstances('access:member_revoked', payload);
  }

  closeBoardRooms(boardIds: readonly string[]): void {
    this.closeBoardsHere(boardIds);
    this.tellOtherInstances('access:boards_closed', { boardIds });
  }

  closeWorkspaceRooms(workspaceId: string, boardIds: readonly string[]): void {
    const payload: WorkspaceBoards = { workspaceId, boardIds };
    this.closeWorkspaceHere(payload);
    this.tellOtherInstances('access:workspace_closed', payload);
  }

  // ---- revocation on this instance -------------------------------------------------------------

  /** Also called by RoomSweeper for a revocation that never arrived. */
  revokeMemberHere({ userId, workspaceId, boardIds }: MemberRevocation): void {
    this.tracker.revokeUser(userId);
    const rooms = this.tracker.boardsOf(workspaceId, boardIds).map(boardRoom);
    if (rooms.length > 0) {
      this.server.local.in(userRoom(userId)).socketsLeave(rooms);
    }
  }

  private closeBoardsHere(boardIds: readonly string[]): void {
    this.tracker.revokeAll();
    for (const boardId of boardIds) {
      this.server.local.in(boardRoom(boardId)).socketsLeave(boardRoom(boardId));
    }
    this.tracker.forgetBoards(boardIds);
  }

  private closeWorkspaceHere({ workspaceId, boardIds }: WorkspaceBoards): void {
    this.closeBoardsHere(this.tracker.boardsOf(workspaceId, boardIds));
  }

  private tellOtherInstances<K extends keyof InterServerEvents>(
    event: K,
    ...args: Parameters<InterServerEvents[K]>
  ): void {
    if (this.clustered) {
      this.server.serverSideEmit(event, ...args);
    }
  }

  /** Distinct viewers of this instance per workspace (RoomSweeper checks that they are members). */
  localViewers(): LocalViewer[] {
    const viewers = new Map<string, LocalViewer>();
    for (const socket of this.server.of('/').sockets.values()) {
      for (const boardId of boardIdsOf(socket.rooms)) {
        const workspaceId = this.tracker.workspaceOf(boardId);
        if (workspaceId !== undefined) {
          const { userId } = socket.data;
          viewers.set(`${workspaceId}:${userId}`, { userId, workspaceId });
        }
      }
    }
    return [...viewers.values()];
  }

  // ---- presence --------------------------------------------------------------------------------

  /** Publishes presence again for every board somebody has open on this instance. */
  recountPresence(): void {
    for (const boardId of boardIdsOf(this.server.of('/').adapter.rooms.keys())) {
      this.presence.schedule(boardId);
    }
  }

  private async viewersOf(boardId: string, scope: 'cluster' | 'local'): Promise<string[]> {
    const target = scope === 'local' ? this.server.local : this.server;
    const sockets = await target.in(boardRoom(boardId)).fetchSockets();
    return sockets.map((socket) => socket.data.userId);
  }

  private publishPresence(boardId: string, userIds: string[], scope: 'cluster' | 'local'): void {
    const target = scope === 'local' ? this.server.local : this.server;
    target.to(boardRoom(boardId)).emit(SOCKET_EVENTS.PRESENCE_UPDATED, {
      eventId: randomUUID(),
      actorId: null,
      clientMutationId: null,
      boardId,
      occurredAt: new Date().toISOString(),
      data: { boardId, userIds },
    });
  }

  private emit<K extends ServerToClientEventName>(
    room: string,
    event: K,
    envelope: SocketEnvelope<ServerToClientPayloads[K]>,
  ): void {
    const operator = this.server.to(room);
    // socket.io resolves emit() arguments through conditional types that TypeScript cannot
    // evaluate for a generic K; the signature of this method keeps every caller type-checked.
    (operator.emit as (name: string, payload: unknown) => boolean).call(operator, event, envelope);
  }
}

function boardIdsOf(rooms: Iterable<string>): string[] {
  return [...rooms]
    .filter((room) => room.startsWith(BOARD_ROOM_PREFIX))
    .map((room) => room.slice(BOARD_ROOM_PREFIX.length));
}

type AckCallback = (response: BoardJoinAck | BoardLeaveAck) => void;

/**
 * Socket.IO passes the client's ack callback as the LAST argument, so `emit('board:join', cb)`
 * arrives as `(cb)`, not `(payload, cb)`. The payload is the first argument unless that is the
 * callback itself (then it is missing and validation answers VALIDATION_ERROR).
 */
export function splitAckArgs(args: readonly unknown[]): { payload: unknown; ack?: AckCallback } {
  const last = args.at(-1);
  if (typeof last !== 'function') {
    return { payload: args[0] };
  }
  return { payload: args.length > 1 ? args[0] : undefined, ack: last as AckCallback };
}
