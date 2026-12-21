/**
 * Socket.IO contract (spec 9). Use `ServerToClientEvents` / `ClientToServerEvents` as the
 * generics of socket.io `Server` and `Socket` on both sides.
 */
import { z } from 'zod';
import type { Role } from '../constants.js';
import type {
  ActivityDto,
  AttachmentDto,
  BoardDto,
  CardSummaryDto,
  ChecklistItemDto,
  CommentDto,
  LabelDto,
  ListDto,
  NotificationDto,
} from '../dto/index.js';
import type { ErrorCode, SocketAuthErrorCode } from '../errors.js';
import { uuidSchema } from '../schemas/common.js';

export const SOCKET_PATH = '/socket.io';

export const SOCKET_EVENTS = {
  // client -> server
  BOARD_JOIN: 'board:join',
  BOARD_LEAVE: 'board:leave',
  // server -> client, room board:{boardId}
  BOARD_UPDATED: 'board:updated',
  BOARD_DELETED: 'board:deleted',
  LIST_CREATED: 'list:created',
  LIST_UPDATED: 'list:updated',
  LIST_MOVED: 'list:moved',
  LIST_DELETED: 'list:deleted',
  CARD_CREATED: 'card:created',
  CARD_UPDATED: 'card:updated',
  CARD_MOVED: 'card:moved',
  CARD_DELETED: 'card:deleted',
  CHECKLIST_CHANGED: 'checklist:changed',
  LABEL_CREATED: 'label:created',
  LABEL_UPDATED: 'label:updated',
  LABEL_DELETED: 'label:deleted',
  COMMENT_CREATED: 'comment:created',
  COMMENT_UPDATED: 'comment:updated',
  COMMENT_DELETED: 'comment:deleted',
  ATTACHMENT_CREATED: 'attachment:created',
  ATTACHMENT_DELETED: 'attachment:deleted',
  ACTIVITY_CREATED: 'activity:created',
  PRESENCE_UPDATED: 'presence:updated',
  // server -> client, room user:{userId}
  NOTIFICATION_CREATED: 'notification:created',
  WORKSPACE_MEMBERSHIP_CHANGED: 'workspace:membership_changed',
  WORKSPACE_ACCESS_REVOKED: 'workspace:access_revoked',
} as const;

export const boardRoom = (boardId: string): `board:${string}` => `board:${boardId}`;
export const userRoom = (userId: string): `user:${string}` => `user:${userId}`;

/** Wrapper of every server -> client event (spec 9.3). */
export interface SocketEnvelope<T> {
  /** Same as the domain event id: lets the client drop duplicates. */
  eventId: string;
  /** Who caused it (`null` for system events). */
  actorId: string | null;
  /** Lets the tab that caused the change ignore its own echo. */
  clientMutationId: string | null;
  boardId: string | null;
  occurredAt: string;
  data: T;
}

export type AccessRevokedReason = 'REMOVED' | 'LEFT' | 'WORKSPACE_DELETED';

/** `data` of each server -> client event (spec 9.4). */
export interface ServerToClientPayloads {
  'board:updated': { board: BoardDto };
  'board:deleted': { boardId: string };
  'list:created': { list: ListDto };
  'list:updated': { list: ListDto };
  'list:moved': { list: ListDto };
  'list:deleted': { listId: string };
  'card:created': { card: CardSummaryDto };
  /** `description` is present only when the description changed. */
  'card:updated': { card: CardSummaryDto; description?: string | null };
  'card:moved': { card: CardSummaryDto; fromListId: string };
  'card:deleted': { cardId: string; listId: string };
  /** Whole checklist after the change (at most `LIMITS.checklistItems` items). */
  'checklist:changed': { cardId: string; items: ChecklistItemDto[] };
  'label:created': { label: LabelDto };
  'label:updated': { label: LabelDto };
  'label:deleted': { labelId: string };
  'comment:created': { comment: CommentDto };
  'comment:updated': { comment: CommentDto };
  'comment:deleted': { commentId: string; cardId: string };
  'attachment:created': { attachment: AttachmentDto };
  'attachment:deleted': { attachmentId: string; cardId: string };
  'activity:created': { activity: ActivityDto };
  /** Distinct users with the board open right now, the receiver included. Not a domain event. */
  'presence:updated': { boardId: string; userIds: string[] };
  'notification:created': { notification: NotificationDto };
  'workspace:membership_changed': { workspaceId: string; role: Role };
  'workspace:access_revoked': { workspaceId: string; reason: AccessRevokedReason };
}
export type ServerToClientEventName = keyof ServerToClientPayloads;

export type ServerToClientEvents = {
  [K in ServerToClientEventName]: (envelope: SocketEnvelope<ServerToClientPayloads[K]>) => void;
};

export const boardJoinSchema = z.object({ boardId: uuidSchema });
export type BoardJoinPayload = z.infer<typeof boardJoinSchema>;
export const boardLeaveSchema = boardJoinSchema;
export type BoardLeavePayload = BoardJoinPayload;

/** Ack error shape mirrors the REST error body (spec 10.3). */
export interface SocketAckError {
  ok: false;
  error: {
    code: Extract<ErrorCode, 'NOT_FOUND' | 'VALIDATION_ERROR' | 'RATE_LIMITED' | 'INTERNAL_ERROR'>;
    message: string;
  };
}
export type BoardJoinAck = { ok: true } | SocketAckError;
export type BoardLeaveAck = { ok: true };

export interface ClientToServerEvents {
  'board:join': (payload: BoardJoinPayload, ack: (response: BoardJoinAck) => void) => void;
  'board:leave': (payload: BoardLeavePayload, ack: (response: BoardLeaveAck) => void) => void;
}

/** `socket.data` on the server after the handshake. */
export interface SocketData {
  userId: string;
}

/** Handshake `auth` sent by the client. */
export interface SocketAuth {
  token: string;
}

/** `connect_error`: `err.message === 'UNAUTHORIZED'`, `err.data` has this shape. */
export interface SocketConnectErrorData {
  code: SocketAuthErrorCode;
}
