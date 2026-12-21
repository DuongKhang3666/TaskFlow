import type {
  ServerToClientEventName,
  ServerToClientPayloads,
  SocketEnvelope,
} from '@taskflow/shared';

/**
 * What the RealtimeListener needs from the socket layer (implemented by RealtimeGateway).
 * Every method is synchronous so a revocation can never interleave with another broadcast.
 */
export abstract class RealtimeBroadcaster {
  /** Emits to room `board:{boardId}`. */
  abstract toBoard<K extends ServerToClientEventName>(
    boardId: string,
    event: K,
    envelope: SocketEnvelope<ServerToClientPayloads[K]>,
  ): void;

  /** Emits to room `user:{userId}` (every tab of that user). */
  abstract toUser<K extends ServerToClientEventName>(
    userId: string,
    event: K,
    envelope: SocketEnvelope<ServerToClientPayloads[K]>,
  ): void;

  /**
   * Makes every socket of `userId` leave the board rooms of `workspaceId`: `boardIds` from the
   * event plus any other board of that workspace joined through an API instance.
   */
  abstract revokeWorkspace(userId: string, workspaceId: string, boardIds: readonly string[]): void;

  /** Empties the rooms of deleted boards (every socket leaves). */
  abstract closeBoardRooms(boardIds: readonly string[]): void;

  /**
   * Empties the board rooms of a deleted workspace: `boardIds` from the event plus any other
   * board of that workspace joined through an API instance.
   */
  abstract closeWorkspaceRooms(workspaceId: string, boardIds: readonly string[]): void;
}
