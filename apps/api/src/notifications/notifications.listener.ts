import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { INVITABLE_ROLES, type InvitableRole } from '@taskflow/shared';
import {
  DOMAIN_EVENTS,
  type DomainEventName,
  type DomainEventPayloads,
} from '../events/domain-events';
import { PrismaService } from '../prisma/prisma.service';
import {
  cardAssignedRecipients,
  commentAddedRecipients,
  commentExcerpt,
  dueSoonRecipients,
  mentionedRecipients,
  type RecipientFilter,
} from './notification-recipients';
import { type NewNotification, NotificationsService } from './notifications.service';

/** Listener options required by spec 6.3: never blocks nor breaks the HTTP response. */
const LISTENER = { async: true, promisify: true } as const;

function isInvitableRole(role: string): role is InvitableRole {
  return INVITABLE_ROLES.some((candidate) => candidate === role);
}

/** Both comment notifications carry the same snapshot (spec 5.7). */
function commentNotification(
  type: 'MENTIONED' | 'COMMENT_ADDED',
  userId: string,
  event: DomainEventPayloads['comment.created'] | DomainEventPayloads['comment.updated'],
): NewNotification {
  return {
    userId,
    type,
    actorId: event.actorId,
    workspaceId: event.workspaceId,
    boardId: event.board.id,
    cardId: event.card.id,
    data: {
      cardTitle: event.card.title,
      boardTitle: event.board.title,
      commentId: event.comment.id,
      commentExcerpt: commentExcerpt(event.comment.body),
    },
  };
}

/**
 * Turns domain events into notifications (spec 5.7). Events arrive after the transaction that
 * caused them committed, so a failed request never notifies anyone. Recipients are computed by
 * the pure functions of notification-recipients.ts against the CURRENT members of the workspace
 * (someone removed between the request and this handler is skipped).
 */
@Injectable()
export class NotificationsListener {
  private readonly logger = new Logger(NotificationsListener.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /** CARD_ASSIGNED to the assignee, unless they assigned themselves (US-CARD-03 AC1). */
  @OnEvent(DOMAIN_EVENTS.CARD_ASSIGNEE_ADDED, LISTENER)
  onAssigneeAdded(event: DomainEventPayloads['card.assignee_added']): Promise<void> {
    return this.run(DOMAIN_EVENTS.CARD_ASSIGNEE_ADDED, event, async () => {
      if (event.assignee.id === event.actorId) {
        return;
      }
      const memberIds = await this.notifications.currentMemberIds(event.workspaceId, [
        event.assignee.id,
      ]);
      const recipients = cardAssignedRecipients(event.assignee.id, {
        actorId: event.actorId,
        memberIds,
      });
      await this.notifications.createMany(
        event,
        recipients.map((userId) => ({
          userId,
          type: 'CARD_ASSIGNED',
          actorId: event.actorId,
          workspaceId: event.workspaceId,
          boardId: event.board.id,
          cardId: event.card.id,
          data: { cardTitle: event.card.title, boardTitle: event.board.title },
        })),
      );
    });
  }

  /**
   * MENTIONED to the mentioned members, COMMENT_ADDED to the other assignees + card creator; the
   * author gets neither (US-CARD-05 AC1, US-CARD-07 AC3). One insert, so nobody can get both.
   */
  @OnEvent(DOMAIN_EVENTS.COMMENT_CREATED, LISTENER)
  onCommentCreated(event: DomainEventPayloads['comment.created']): Promise<void> {
    return this.run(DOMAIN_EVENTS.COMMENT_CREATED, event, async () => {
      const { card } = event;
      const mentionedIds = event.comment.mentions.map((user) => user.id);
      const filter = await this.commentFilter(event, [
        ...mentionedIds,
        ...card.assigneeIds,
        card.createdById,
      ]);
      if (!filter) {
        return;
      }
      await this.notifications.createMany(event, [
        ...mentionedRecipients(mentionedIds, filter).map((userId) =>
          commentNotification('MENTIONED', userId, event),
        ),
        ...commentAddedRecipients(card, mentionedIds, filter).map((userId) =>
          commentNotification('COMMENT_ADDED', userId, event),
        ),
      ]);
    });
  }

  /** An edit only notifies the people it mentions for the first time (US-CARD-07 AC3). */
  @OnEvent(DOMAIN_EVENTS.COMMENT_UPDATED, LISTENER)
  onCommentUpdated(event: DomainEventPayloads['comment.updated']): Promise<void> {
    return this.run(DOMAIN_EVENTS.COMMENT_UPDATED, event, async () => {
      const filter = await this.commentFilter(event, event.addedMentionIds);
      if (!filter) {
        return;
      }
      await this.notifications.createMany(
        event,
        mentionedRecipients(event.addedMentionIds, filter).map((userId) =>
          commentNotification('MENTIONED', userId, event),
        ),
      );
    });
  }

  /** WORKSPACE_INVITED to the user owning the invited e-mail, when that account exists. */
  @OnEvent(DOMAIN_EVENTS.INVITATION_CREATED, LISTENER)
  onInvitationCreated(event: DomainEventPayloads['invitation.created']): Promise<void> {
    return this.run(DOMAIN_EVENTS.INVITATION_CREATED, event, async () => {
      const user = await this.prisma.user.findUnique({
        where: { email: event.invitation.email },
        select: { id: true },
      });
      if (!user || user.id === event.actorId) {
        return;
      }
      const notified = await this.alreadyNotifiedInvitations(user.id, [event.invitation.id]);
      if (notified.has(event.invitation.id)) {
        return;
      }
      await this.notifications.createMany(event, [
        {
          userId: user.id,
          type: 'WORKSPACE_INVITED',
          actorId: event.actorId,
          workspaceId: event.workspaceId,
          boardId: null,
          cardId: null,
          data: {
            workspaceName: event.workspaceName,
            invitationId: event.invitation.id,
            role: event.role,
            inviterName: event.inviterName,
          },
        },
      ]);
    });
  }

  /**
   * A new account (password or Google) gets one WORKSPACE_INVITED per invitation still pending
   * for its e-mail; the inviter is the actor (the new user did not cause them).
   */
  @OnEvent(DOMAIN_EVENTS.USER_REGISTERED, LISTENER)
  onUserRegistered(event: DomainEventPayloads['user.registered']): Promise<void> {
    return this.run(DOMAIN_EVENTS.USER_REGISTERED, event, async () => {
      const invitations = await this.prisma.workspaceInvitation.findMany({
        where: { email: event.user.email, status: 'PENDING', expiresAt: { gt: new Date() } },
        select: {
          id: true,
          role: true,
          workspaceId: true,
          invitedById: true,
          workspace: { select: { name: true } },
          invitedBy: { select: { name: true } },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      if (invitations.length === 0) {
        return;
      }
      const notified = await this.alreadyNotifiedInvitations(
        event.user.id,
        invitations.map((invitation) => invitation.id),
      );
      const rows: NewNotification[] = [];
      for (const invitation of invitations) {
        const { role } = invitation;
        if (notified.has(invitation.id) || !isInvitableRole(role)) {
          continue;
        }
        rows.push({
          userId: event.user.id,
          type: 'WORKSPACE_INVITED',
          actorId: invitation.invitedById,
          workspaceId: invitation.workspaceId,
          boardId: null,
          cardId: null,
          data: {
            workspaceName: invitation.workspace.name,
            invitationId: invitation.id,
            role,
            inviterName: invitation.invitedBy?.name ?? null,
          },
        });
      }
      await this.notifications.createMany(event, rows);
    });
  }

  /** CARD_DUE_SOON (emitted by DueSoonScheduler after it claimed the card, actorId = null). */
  @OnEvent(DOMAIN_EVENTS.CARD_DUE_SOON, LISTENER)
  onCardDueSoon(event: DomainEventPayloads['card.due_soon']): Promise<void> {
    return this.run(DOMAIN_EVENTS.CARD_DUE_SOON, event, async () => {
      const { card, board } = event;
      const candidates = [...card.assigneeIds, card.createdById].filter(
        (id): id is string => id !== null,
      );
      const memberIds = await this.notifications.currentMemberIds(event.workspaceId, candidates);
      const recipients = dueSoonRecipients(card, memberIds);
      await this.notifications.createMany(
        event,
        recipients.map((userId) => ({
          userId,
          type: 'CARD_DUE_SOON',
          actorId: null,
          workspaceId: event.workspaceId,
          boardId: board.id,
          cardId: card.id,
          data: { cardTitle: card.title, boardTitle: board.title, dueAt: card.dueAt },
        })),
      );
    });
  }

  /** Current members among `candidates`, or null (no query) when only the author is left. */
  private async commentFilter(
    event: { actorId: string | null; workspaceId: string },
    candidates: ReadonlyArray<string | null>,
  ): Promise<RecipientFilter | null> {
    const others = candidates.filter((id): id is string => id !== null && id !== event.actorId);
    if (others.length === 0) {
      return null;
    }
    const memberIds = await this.notifications.currentMemberIds(event.workspaceId, others);
    return { actorId: event.actorId, memberIds };
  }

  /**
   * Invitation ids among `invitationIds` this user already has a WORKSPACE_INVITED for. Guards the
   * invite-then-register overlap (both `invitation.created` and `user.registered` can see it).
   */
  private async alreadyNotifiedInvitations(
    userId: string,
    invitationIds: readonly string[],
  ): Promise<Set<string>> {
    const existing = await this.prisma.notification.findMany({
      where: {
        userId,
        type: 'WORKSPACE_INVITED',
        OR: invitationIds.map((id) => ({ data: { path: ['invitationId'], equals: id } })),
      },
      select: { data: true },
    });
    const ids = new Set<string>();
    for (const { data } of existing) {
      if (data !== null && typeof data === 'object' && !Array.isArray(data)) {
        const id = data.invitationId;
        if (typeof id === 'string') {
          ids.add(id);
        }
      }
    }
    return ids;
  }

  /** A listener error is logged with the event name + eventId and never rethrown (spec 6.3). */
  private async run(
    name: DomainEventName,
    event: { eventId: string },
    body: () => Promise<void>,
  ): Promise<void> {
    try {
      await body();
    } catch (error) {
      this.logger.error(
        `Notification listener failed event=${name} eventId=${event.eventId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
