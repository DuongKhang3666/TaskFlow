/**
 * Internal domain events (spec 6.3, 9.4). Owner: Lead (contract).
 * Core services emit them AFTER the transaction commits; Realtime / Notifications / Attachments /
 * Activities only listen. Names use `entity.action`; socket events use `entity:action`.
 */
import type {
  ActivityDto,
  AttachmentDto,
  AttachmentResourceType,
  BoardDto,
  CardSummaryDto,
  ChecklistItemDto,
  CommentDto,
  InvitableRole,
  InvitationDto,
  LabelDto,
  ListDto,
  MemberDto,
  NotificationDto,
  Role,
  UserSummary,
} from '@taskflow/shared';

export const DOMAIN_EVENTS = {
  USER_REGISTERED: 'user.registered',
  WORKSPACE_UPDATED: 'workspace.updated',
  WORKSPACE_DELETED: 'workspace.deleted',
  WORKSPACE_MEMBER_ADDED: 'workspace.member_added',
  WORKSPACE_MEMBER_ROLE_CHANGED: 'workspace.member_role_changed',
  WORKSPACE_MEMBER_REMOVED: 'workspace.member_removed',
  WORKSPACE_OWNERSHIP_TRANSFERRED: 'workspace.ownership_transferred',
  INVITATION_CREATED: 'invitation.created',
  BOARD_CREATED: 'board.created',
  BOARD_UPDATED: 'board.updated',
  BOARD_DELETED: 'board.deleted',
  LIST_CREATED: 'list.created',
  LIST_UPDATED: 'list.updated',
  LIST_MOVED: 'list.moved',
  LIST_DELETED: 'list.deleted',
  CARD_CREATED: 'card.created',
  CARD_UPDATED: 'card.updated',
  CARD_MOVED: 'card.moved',
  CARD_DELETED: 'card.deleted',
  CARD_ASSIGNEE_ADDED: 'card.assignee_added',
  CARD_ASSIGNEE_REMOVED: 'card.assignee_removed',
  CARD_LABEL_ADDED: 'card.label_added',
  CARD_LABEL_REMOVED: 'card.label_removed',
  CARD_DUE_SOON: 'card.due_soon',
  CHECKLIST_CHANGED: 'checklist.changed',
  LABEL_CREATED: 'label.created',
  LABEL_UPDATED: 'label.updated',
  LABEL_DELETED: 'label.deleted',
  COMMENT_CREATED: 'comment.created',
  COMMENT_UPDATED: 'comment.updated',
  COMMENT_DELETED: 'comment.deleted',
  ATTACHMENT_CREATED: 'attachment.created',
  ATTACHMENT_DELETED: 'attachment.deleted',
  NOTIFICATION_CREATED: 'notification.created',
  ACTIVITY_CREATED: 'activity.created',
} as const;
export type DomainEventName = (typeof DOMAIN_EVENTS)[keyof typeof DOMAIN_EVENTS];

/** Fields of every workspace-scoped event. */
export interface BaseDomainEvent {
  /** uuid, reused as the socket envelope `eventId`. */
  eventId: string;
  /** null for scheduler / system events. */
  actorId: string | null;
  clientMutationId: string | null;
  workspaceId: string;
  /** null for workspace-level events. */
  boardId: string | null;
  /** ISO 8601. */
  occurredAt: string;
}

/** Events that do not belong to a workspace (registration, notifications). */
export interface GlobalDomainEvent extends Omit<BaseDomainEvent, 'workspaceId' | 'boardId'> {
  workspaceId: string | null;
  boardId: string | null;
}

/** One changed field of an `*.updated` event (only fields that actually changed). */
export interface FieldChange {
  field: string;
  from: unknown;
  to: unknown;
}

/** Snapshot needed to delete Cloudinary files after the DB rows are gone. */
export interface AttachmentRef {
  publicId: string;
  resourceType: AttachmentResourceType;
}

export interface BoardRef {
  id: string;
  title: string;
}
export interface ListRef {
  id: string;
  title: string;
}
export interface CardRef {
  id: string;
  title: string;
  listId: string;
  createdById: string | null;
  assigneeIds: string[];
}

export interface WorkspaceSnapshot {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DomainEventPayloads {
  'user.registered': GlobalDomainEvent & {
    user: { id: string; email: string; name: string };
    via: 'PASSWORD' | 'GOOGLE';
  };

  'workspace.updated': BaseDomainEvent & { workspace: WorkspaceSnapshot; changes: FieldChange[] };
  'workspace.deleted': BaseDomainEvent & {
    workspace: { id: string; name: string };
    memberUserIds: string[];
    boardIds: string[];
    attachments: AttachmentRef[];
  };
  'workspace.member_added': BaseDomainEvent & { member: MemberDto };
  'workspace.member_role_changed': BaseDomainEvent & { member: MemberDto; previousRole: Role };
  'workspace.member_removed': BaseDomainEvent & {
    userId: string;
    reason: 'REMOVED' | 'LEFT';
    /** Board ids of the workspace: the realtime listener makes the user's sockets leave them. */
    boardIds: string[];
  };
  'workspace.ownership_transferred': BaseDomainEvent & {
    previousOwnerId: string;
    newOwnerId: string;
    members: MemberDto[];
  };
  'invitation.created': BaseDomainEvent & {
    invitation: InvitationDto;
    workspaceName: string;
    inviterName: string | null;
    role: InvitableRole;
    /** Holds the secret token: for the invitation e-mail only, never log or broadcast it. */
    inviteUrl: string;
  };

  'board.created': BaseDomainEvent & { board: BoardDto };
  'board.updated': BaseDomainEvent & { board: BoardDto; changes: FieldChange[] };
  'board.deleted': BaseDomainEvent & { board: BoardRef; attachments: AttachmentRef[] };

  'list.created': BaseDomainEvent & { list: ListDto };
  'list.updated': BaseDomainEvent & { list: ListDto; changes: FieldChange[] };
  'list.moved': BaseDomainEvent & { list: ListDto };
  'list.deleted': BaseDomainEvent & {
    list: ListRef;
    cardIds: string[];
    attachments: AttachmentRef[];
  };

  'card.created': BaseDomainEvent & { card: CardSummaryDto; list: ListRef };
  /** `description` is present only when the description changed. */
  'card.updated': BaseDomainEvent & {
    card: CardSummaryDto;
    changes: FieldChange[];
    description?: string | null;
  };
  'card.moved': BaseDomainEvent & {
    card: CardSummaryDto;
    fromListId: string;
    fromList: ListRef;
    toList: ListRef;
  };
  'card.deleted': BaseDomainEvent & {
    card: { id: string; title: string; listId: string };
    attachments: AttachmentRef[];
  };
  'card.assignee_added': BaseDomainEvent & {
    card: CardSummaryDto;
    assignee: UserSummary;
    board: BoardRef;
  };
  'card.assignee_removed': BaseDomainEvent & {
    card: CardSummaryDto;
    assignee: UserSummary;
    board: BoardRef;
  };
  'card.label_added': BaseDomainEvent & { card: CardSummaryDto; label: LabelDto };
  'card.label_removed': BaseDomainEvent & { card: CardSummaryDto; label: LabelDto };
  /** Emitted by DueSoonScheduler (actorId = null). */
  'card.due_soon': BaseDomainEvent & { card: CardRef & { dueAt: string }; board: BoardRef };

  /** Whole checklist after the change, ordered by position. */
  'checklist.changed': BaseDomainEvent & { cardId: string; items: ChecklistItemDto[] };

  'label.created': BaseDomainEvent & { label: LabelDto };
  'label.updated': BaseDomainEvent & { label: LabelDto };
  'label.deleted': BaseDomainEvent & { label: LabelDto };

  'comment.created': BaseDomainEvent & { comment: CommentDto; card: CardRef; board: BoardRef };
  'comment.updated': BaseDomainEvent & {
    comment: CommentDto;
    card: CardRef;
    board: BoardRef;
    /** Mentioned now but not before the edit: only these are notified. */
    addedMentionIds: string[];
  };
  'comment.deleted': BaseDomainEvent & { commentId: string; cardId: string };

  'attachment.created': BaseDomainEvent & { attachment: AttachmentDto; card: CardRef };
  'attachment.deleted': BaseDomainEvent & {
    attachmentId: string;
    cardId: string;
    file: AttachmentRef;
  };

  'notification.created': GlobalDomainEvent & {
    recipientId: string;
    notification: NotificationDto;
  };
  'activity.created': BaseDomainEvent & { activity: ActivityDto };
}

/** Compile-time guard: every name in DOMAIN_EVENTS has a payload and vice versa. */
type _AssertSameKeys = [DomainEventName] extends [keyof DomainEventPayloads]
  ? [keyof DomainEventPayloads] extends [DomainEventName]
    ? true
    : never
  : never;
export const DOMAIN_EVENTS_COMPLETE: _AssertSameKeys = true;
