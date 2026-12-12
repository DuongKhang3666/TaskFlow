import { Logger } from '@nestjs/common';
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
import { BoardAccessTracker } from './board-access-tracker';
import { BoardJoinHandler, createJoinGuard } from './board-join.handler';
import { RealtimeBroadcaster } from './realtime-broadcaster';
import { REALTIME_LIMITS, type RealtimeServer, type RealtimeSocket } from './realtime.types';
import { createSocketAuthMiddleware } from './socket-auth.middleware';

/**
 * Socket.IO gateway (spec 9): default namespace on the HTTP server, path `/socket.io`.
 *
 * - Handshake: `io.use` verifies `auth.token` (socket-auth.middleware.ts); `socket.data.userId`
 *   is set and the socket joins `user:{userId}`.
 * - `board:join` / `board:leave` with acks (board-join.handler.ts). Clients never mutate data
 *   through the socket (ADR-10).
 * - Broadcasting is driven by RealtimeListener through the RealtimeBroadcaster methods.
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
  implements OnGatewayInit<RealtimeServer>, OnGatewayConnection<RealtimeSocket>
{
  private readonly logger = new Logger(RealtimeGateway.name);
  private readonly joins: BoardJoinHandler;

  @WebSocketServer()
  server!: RealtimeServer;

  constructor(
    private readonly tokens: AccessTokenService,
    access: AccessService,
    private readonly tracker: BoardAccessTracker,
  ) {
    super();
    this.joins = new BoardJoinHandler(access, tracker, this.logger);
  }

  afterInit(server: RealtimeServer): void {
    server.use(createSocketAuthMiddleware(this.tokens, this.logger));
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
    this.tracker.revokeUser(userId);
    const rooms = this.tracker.boardsOf(workspaceId, boardIds).map(boardRoom);
    if (rooms.length > 0) {
      this.server.in(userRoom(userId)).socketsLeave(rooms);
    }
  }

  closeBoardRooms(boardIds: readonly string[]): void {
    this.tracker.revokeAll();
    for (const boardId of boardIds) {
      this.server.in(boardRoom(boardId)).socketsLeave(boardRoom(boardId));
    }
    this.tracker.forgetBoards(boardIds);
  }

  closeWorkspaceRooms(workspaceId: string, boardIds: readonly string[]): void {
    this.closeBoardRooms(this.tracker.boardsOf(workspaceId, boardIds));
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
