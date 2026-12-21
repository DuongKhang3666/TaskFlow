import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { type CardSummaryDto, type Role, SOCKET_EVENTS } from '@taskflow/shared';
import {
  type BaseDomainEvent,
  DOMAIN_EVENTS,
  type DomainEventName,
  type DomainEventPayloads,
} from '../events/domain-events';
import { toEnvelope } from './envelope';
import { RealtimeBroadcaster } from './realtime-broadcaster';

/** Listener options required by spec 6.3: never blocks nor breaks the HTTP response. */
const LISTENER = { async: true, promisify: true } as const;

/**
 * Domain event -> socket event mapping of spec 9.4. Events arrive AFTER the transaction committed
 * (core services emit after `$transaction` resolves), so nothing uncommitted is ever broadcast.
 *
 * Every handler body is synchronous: EventEmitter2 runs async listeners in emission order, so a
 * revocation (member removed) is fully applied before the next event is broadcast. A removed
 * member therefore receives nothing of the workspace's boards after `workspace:access_revoked`.
 *
 * Not broadcast (spec 9.4): board.created, workspace.updated, invitation.created,
 * user.registered, card.due_soon.
 */
@Injectable()
export class RealtimeListener {
  private readonly logger = new Logger(RealtimeListener.name);

  constructor(private readonly broadcaster: RealtimeBroadcaster) {}

  // ---- board room ----------------------------------------------------------------------------

  @OnEvent(DOMAIN_EVENTS.BOARD_UPDATED, LISTENER)
  onBoardUpdated(event: DomainEventPayloads['board.updated']): void {
    this.run(DOMAIN_EVENTS.BOARD_UPDATED, event, () => {
      const boardId = event.board.id;
      this.broadcaster.toBoard(
        boardId,
        SOCKET_EVENTS.BOARD_UPDATED,
        toEnvelope(event, { board: event.board }, boardId),
      );
    });
  }

  /** Emit first, then empty the room (spec 9.4). */
  @OnEvent(DOMAIN_EVENTS.BOARD_DELETED, LISTENER)
  onBoardDeleted(event: DomainEventPayloads['board.deleted']): void {
    this.run(DOMAIN_EVENTS.BOARD_DELETED, event, () => {
      const boardId = event.board.id;
      this.broadcaster.toBoard(
        boardId,
        SOCKET_EVENTS.BOARD_DELETED,
        toEnvelope(event, { boardId }, boardId),
      );
      this.broadcaster.closeBoardRooms([boardId]);
    });
  }

  @OnEvent(DOMAIN_EVENTS.LIST_CREATED, LISTENER)
  onListCreated(event: DomainEventPayloads['list.created']): void {
    this.run(DOMAIN_EVENTS.LIST_CREATED, event, () => {
      const boardId = requireBoardId(event);
      this.broadcaster.toBoard(
        boardId,
        SOCKET_EVENTS.LIST_CREATED,
        toEnvelope(event, { list: event.list }, boardId),
      );
    });
  }

  @OnEvent(DOMAIN_EVENTS.LIST_UPDATED, LISTENER)
  onListUpdated(event: DomainEventPayloads['list.updated']): void {
    this.run(DOMAIN_EVENTS.LIST_UPDATED, event, () => {
      const boardId = requireBoardId(event);
      this.broadcaster.toBoard(
        boardId,
        SOCKET_EVENTS.LIST_UPDATED,
        toEnvelope(event, { list: event.list }, boardId),
      );
    });
  }

  @OnEvent(DOMAIN_EVENTS.LIST_MOVED, LISTENER)
  onListMoved(event: DomainEventPayloads['list.moved']): void {
    this.run(DOMAIN_EVENTS.LIST_MOVED, event, () => {
      const boardId = requireBoardId(event);
      this.broadcaster.toBoard(
        boardId,
        SOCKET_EVENTS.LIST_MOVED,
        toEnvelope(event, { list: event.list }, boardId),
      );
    });
  }

  @OnEvent(DOMAIN_EVENTS.LIST_DELETED, LISTENER)
  onListDeleted(event: DomainEventPayloads['list.deleted']): void {
    this.run(DOMAIN_EVENTS.LIST_DELETED, event, () => {
      const boardId = requireBoardId(event);
      this.broadcaster.toBoard(
        boardId,
        SOCKET_EVENTS.LIST_DELETED,
        toEnvelope(event, { listId: event.list.id }, boardId),
      );
    });
  }

  @OnEvent(DOMAIN_EVENTS.CARD_CREATED, LISTENER)
  onCardCreated(event: DomainEventPayloads['card.created']): void {
    this.run(DOMAIN_EVENTS.CARD_CREATED, event, () => {
      const boardId = requireBoardId(event);
      this.broadcaster.toBoard(
        boardId,
        SOCKET_EVENTS.CARD_CREATED,
        toEnvelope(event, { card: event.card }, boardId),
      );
    });
  }

  /** `description` is forwarded only when the event carries it (= the description changed). */
  @OnEvent(DOMAIN_EVENTS.CARD_UPDATED, LISTENER)
  onCardUpdated(event: DomainEventPayloads['card.updated']): void {
    this.run(DOMAIN_EVENTS.CARD_UPDATED, event, () => {
      const boardId = requireBoardId(event);
      const data =
        event.description === undefined
          ? { card: event.card }
          : { card: event.card, description: event.description };
      this.broadcaster.toBoard(
        boardId,
        SOCKET_EVENTS.CARD_UPDATED,
        toEnvelope(event, data, boardId),
      );
    });
  }

  @OnEvent(DOMAIN_EVENTS.CARD_MOVED, LISTENER)
  onCardMoved(event: DomainEventPayloads['card.moved']): void {
    this.run(DOMAIN_EVENTS.CARD_MOVED, event, () => {
      const boardId = requireBoardId(event);
      this.broadcaster.toBoard(
        boardId,
        SOCKET_EVENTS.CARD_MOVED,
        toEnvelope(event, { card: event.card, fromListId: event.fromListId }, boardId),
      );
    });
  }

  @OnEvent(DOMAIN_EVENTS.CARD_DELETED, LISTENER)
  onCardDeleted(event: DomainEventPayloads['card.deleted']): void {
    this.run(DOMAIN_EVENTS.CARD_DELETED, event, () => {
      const boardId = requireBoardId(event);
      this.broadcaster.toBoard(
        boardId,
        SOCKET_EVENTS.CARD_DELETED,
        toEnvelope(event, { cardId: event.card.id, listId: event.card.listId }, boardId),
      );
    });
  }

  /** Whole checklist (ADR-27); no activity, no notification (US-CARD-06 AC3). */
  @OnEvent(DOMAIN_EVENTS.CHECKLIST_CHANGED, LISTENER)
  onChecklistChanged(event: DomainEventPayloads['checklist.changed']): void {
    this.run(DOMAIN_EVENTS.CHECKLIST_CHANGED, event, () => {
      const boardId = requireBoardId(event);
      this.broadcaster.toBoard(
        boardId,
        SOCKET_EVENTS.CHECKLIST_CHANGED,
        toEnvelope(event, { cardId: event.cardId, items: event.items }, boardId),
      );
    });
  }

  /** Assignee / label links change the card summary: clients replace the card (spec 9.4). */
  @OnEvent(DOMAIN_EVENTS.CARD_ASSIGNEE_ADDED, LISTENER)
  onCardAssigneeAdded(event: DomainEventPayloads['card.assignee_added']): void {
    this.cardSummaryChanged(DOMAIN_EVENTS.CARD_ASSIGNEE_ADDED, event);
  }

  @OnEvent(DOMAIN_EVENTS.CARD_ASSIGNEE_REMOVED, LISTENER)
  onCardAssigneeRemoved(event: DomainEventPayloads['card.assignee_removed']): void {
    this.cardSummaryChanged(DOMAIN_EVENTS.CARD_ASSIGNEE_REMOVED, event);
  }

  @OnEvent(DOMAIN_EVENTS.CARD_LABEL_ADDED, LISTENER)
  onCardLabelAdded(event: DomainEventPayloads['card.label_added']): void {
    this.cardSummaryChanged(DOMAIN_EVENTS.CARD_LABEL_ADDED, event);
  }

  @OnEvent(DOMAIN_EVENTS.CARD_LABEL_REMOVED, LISTENER)
  onCardLabelRemoved(event: DomainEventPayloads['card.label_removed']): void {
    this.cardSummaryChanged(DOMAIN_EVENTS.CARD_LABEL_REMOVED, event);
  }

  @OnEvent(DOMAIN_EVENTS.LABEL_CREATED, LISTENER)
  onLabelCreated(event: DomainEventPayloads['label.created']): void {
    this.run(DOMAIN_EVENTS.LABEL_CREATED, event, () => {
      const boardId = requireBoardId(event);
      this.broadcaster.toBoard(
        boardId,
        SOCKET_EVENTS.LABEL_CREATED,
        toEnvelope(event, { label: event.label }, boardId),
      );
    });
  }

  @OnEvent(DOMAIN_EVENTS.LABEL_UPDATED, LISTENER)
  onLabelUpdated(event: DomainEventPayloads['label.updated']): void {
    this.run(DOMAIN_EVENTS.LABEL_UPDATED, event, () => {
      const boardId = requireBoardId(event);
      this.broadcaster.toBoard(
        boardId,
        SOCKET_EVENTS.LABEL_UPDATED,
        toEnvelope(event, { label: event.label }, boardId),
      );
    });
  }

  /** Clients drop the label from every card's `labelIds` (US-CARD-04 AC3). */
  @OnEvent(DOMAIN_EVENTS.LABEL_DELETED, LISTENER)
  onLabelDeleted(event: DomainEventPayloads['label.deleted']): void {
    this.run(DOMAIN_EVENTS.LABEL_DELETED, event, () => {
      const boardId = requireBoardId(event);
      this.broadcaster.toBoard(
        boardId,
        SOCKET_EVENTS.LABEL_DELETED,
        toEnvelope(event, { labelId: event.label.id }, boardId),
      );
    });
  }

  /** Only the CommentDto is sent: the card/board snapshots are for NotificationsListener. */
  @OnEvent(DOMAIN_EVENTS.COMMENT_CREATED, LISTENER)
  onCommentCreated(event: DomainEventPayloads['comment.created']): void {
    this.run(DOMAIN_EVENTS.COMMENT_CREATED, event, () => {
      const boardId = requireBoardId(event);
      this.broadcaster.toBoard(
        boardId,
        SOCKET_EVENTS.COMMENT_CREATED,
        toEnvelope(event, { comment: event.comment }, boardId),
      );
    });
  }

  @OnEvent(DOMAIN_EVENTS.COMMENT_UPDATED, LISTENER)
  onCommentUpdated(event: DomainEventPayloads['comment.updated']): void {
    this.run(DOMAIN_EVENTS.COMMENT_UPDATED, event, () => {
      const boardId = requireBoardId(event);
      this.broadcaster.toBoard(
        boardId,
        SOCKET_EVENTS.COMMENT_UPDATED,
        toEnvelope(event, { comment: event.comment }, boardId),
      );
    });
  }

  @OnEvent(DOMAIN_EVENTS.COMMENT_DELETED, LISTENER)
  onCommentDeleted(event: DomainEventPayloads['comment.deleted']): void {
    this.run(DOMAIN_EVENTS.COMMENT_DELETED, event, () => {
      const boardId = requireBoardId(event);
      this.broadcaster.toBoard(
        boardId,
        SOCKET_EVENTS.COMMENT_DELETED,
        toEnvelope(event, { commentId: event.commentId, cardId: event.cardId }, boardId),
      );
    });
  }

  /** Only the AttachmentDto is sent (no Cloudinary public id). */
  @OnEvent(DOMAIN_EVENTS.ATTACHMENT_CREATED, LISTENER)
  onAttachmentCreated(event: DomainEventPayloads['attachment.created']): void {
    this.run(DOMAIN_EVENTS.ATTACHMENT_CREATED, event, () => {
      const boardId = requireBoardId(event);
      this.broadcaster.toBoard(
        boardId,
        SOCKET_EVENTS.ATTACHMENT_CREATED,
        toEnvelope(event, { attachment: event.attachment }, boardId),
      );
    });
  }

  /** `file` (Cloudinary public id) stays server-side; it is only for the cleanup listener. */
  @OnEvent(DOMAIN_EVENTS.ATTACHMENT_DELETED, LISTENER)
  onAttachmentDeleted(event: DomainEventPayloads['attachment.deleted']): void {
    this.run(DOMAIN_EVENTS.ATTACHMENT_DELETED, event, () => {
      const boardId = requireBoardId(event);
      this.broadcaster.toBoard(
        boardId,
        SOCKET_EVENTS.ATTACHMENT_DELETED,
        toEnvelope(event, { attachmentId: event.attachmentId, cardId: event.cardId }, boardId),
      );
    });
  }

  /** Activity log row (US-ACT-01 AC3); the event is emitted by ActivitiesService after insert. */
  @OnEvent(DOMAIN_EVENTS.ACTIVITY_CREATED, LISTENER)
  onActivityCreated(event: DomainEventPayloads['activity.created']): void {
    this.run(DOMAIN_EVENTS.ACTIVITY_CREATED, event, () => {
      const boardId = event.activity.boardId;
      this.broadcaster.toBoard(
        boardId,
        SOCKET_EVENTS.ACTIVITY_CREATED,
        toEnvelope(event, { activity: event.activity }, boardId),
      );
    });
  }

  // ---- user rooms ----------------------------------------------------------------------------

  /** Every tab of the recipient (spec 5.7). Envelope `boardId` is null like other user events. */
  @OnEvent(DOMAIN_EVENTS.NOTIFICATION_CREATED, LISTENER)
  onNotificationCreated(event: DomainEventPayloads['notification.created']): void {
    this.run(DOMAIN_EVENTS.NOTIFICATION_CREATED, event, () => {
      this.broadcaster.toUser(
        event.recipientId,
        SOCKET_EVENTS.NOTIFICATION_CREATED,
        toEnvelope(event, { notification: event.notification }, null),
      );
    });
  }

  @OnEvent(DOMAIN_EVENTS.WORKSPACE_MEMBER_ADDED, LISTENER)
  onMemberAdded(event: DomainEventPayloads['workspace.member_added']): void {
    this.run(DOMAIN_EVENTS.WORKSPACE_MEMBER_ADDED, event, () => {
      this.membershipChanged(event, event.member.user.id, event.member.role);
    });
  }

  @OnEvent(DOMAIN_EVENTS.WORKSPACE_MEMBER_ROLE_CHANGED, LISTENER)
  onMemberRoleChanged(event: DomainEventPayloads['workspace.member_role_changed']): void {
    this.run(DOMAIN_EVENTS.WORKSPACE_MEMBER_ROLE_CHANGED, event, () => {
      this.membershipChanged(event, event.member.user.id, event.member.role);
    });
  }

  /** Sent to both users: the new owner (OWNER) and the previous owner (now ADMIN). */
  @OnEvent(DOMAIN_EVENTS.WORKSPACE_OWNERSHIP_TRANSFERRED, LISTENER)
  onOwnershipTransferred(event: DomainEventPayloads['workspace.ownership_transferred']): void {
    this.run(DOMAIN_EVENTS.WORKSPACE_OWNERSHIP_TRANSFERRED, event, () => {
      const roleOf = (userId: string, fallback: Role): Role =>
        event.members.find((member) => member.user.id === userId)?.role ?? fallback;
      this.membershipChanged(event, event.newOwnerId, roleOf(event.newOwnerId, 'OWNER'));
      this.membershipChanged(event, event.previousOwnerId, roleOf(event.previousOwnerId, 'ADMIN'));
    });
  }

  /** Leave the workspace's board rooms FIRST, then tell the user (spec 9.4, US-RT-04). */
  @OnEvent(DOMAIN_EVENTS.WORKSPACE_MEMBER_REMOVED, LISTENER)
  onMemberRemoved(event: DomainEventPayloads['workspace.member_removed']): void {
    this.run(DOMAIN_EVENTS.WORKSPACE_MEMBER_REMOVED, event, () => {
      this.broadcaster.revokeWorkspace(event.userId, event.workspaceId, event.boardIds);
      this.broadcaster.toUser(
        event.userId,
        SOCKET_EVENTS.WORKSPACE_ACCESS_REVOKED,
        toEnvelope(event, { workspaceId: event.workspaceId, reason: event.reason }, null),
      );
    });
  }

  /** Every member is told, then the board rooms are emptied (spec 9.4). */
  @OnEvent(DOMAIN_EVENTS.WORKSPACE_DELETED, LISTENER)
  onWorkspaceDeleted(event: DomainEventPayloads['workspace.deleted']): void {
    this.run(DOMAIN_EVENTS.WORKSPACE_DELETED, event, () => {
      const envelope = toEnvelope(
        event,
        { workspaceId: event.workspace.id, reason: 'WORKSPACE_DELETED' as const },
        null,
      );
      for (const userId of new Set(event.memberUserIds)) {
        this.broadcaster.toUser(userId, SOCKET_EVENTS.WORKSPACE_ACCESS_REVOKED, envelope);
      }
      this.broadcaster.closeWorkspaceRooms(event.workspace.id, event.boardIds);
    });
  }

  // ---- helpers -------------------------------------------------------------------------------

  private cardSummaryChanged(
    name: DomainEventName,
    event: BaseDomainEvent & { card: CardSummaryDto },
  ): void {
    this.run(name, event, () => {
      const boardId = requireBoardId(event);
      this.broadcaster.toBoard(
        boardId,
        SOCKET_EVENTS.CARD_UPDATED,
        toEnvelope(event, { card: event.card }, boardId),
      );
    });
  }

  private membershipChanged(event: BaseDomainEvent, userId: string, role: Role): void {
    this.broadcaster.toUser(
      userId,
      SOCKET_EVENTS.WORKSPACE_MEMBERSHIP_CHANGED,
      toEnvelope(event, { workspaceId: event.workspaceId, role }, null),
    );
  }

  /** A listener error is logged with the event name + eventId and never rethrown (spec 6.3). */
  private run(name: DomainEventName, event: { eventId: string }, body: () => void): void {
    try {
      body();
    } catch (error) {
      this.logger.error(
        `Realtime broadcast failed event=${name} eventId=${event.eventId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}

/** Board-scoped events always carry their board id; a missing one is a bug upstream. */
function requireBoardId(event: BaseDomainEvent): string {
  if (event.boardId === null) {
    throw new Error('Board-scoped domain event without boardId');
  }
  return event.boardId;
}
