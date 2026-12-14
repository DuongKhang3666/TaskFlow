import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import {
  type BaseDomainEvent,
  DOMAIN_EVENTS,
  type DomainEventName,
  type DomainEventPayloads,
} from '../events/domain-events';
import { ActivitiesService } from './activities.service';
import {
  assigneeActivities,
  attachmentCreatedActivities,
  boardUpdatedActivities,
  cardCreatedActivities,
  cardDeletedActivities,
  cardMovedActivities,
  cardUpdatedActivities,
  commentCreatedActivities,
  labelActivities,
  listCreatedActivities,
  listDeletedActivities,
  listUpdatedActivities,
} from './activity-builders';
import type { NewActivity } from './activity-data';

/** Listener options required by spec 6.3: never blocks nor breaks the HTTP response. */
const LISTENER = { async: true, promisify: true } as const;

/**
 * Writes the activity log from domain events (spec 6.3 ActivitiesModule, ADR-24). Events arrive
 * after the transaction that caused them committed, so a failed request never logs anything.
 * The rows are built by the pure functions of activity-builders.ts; ActivitiesService inserts
 * them and emits `activity.created`.
 */
@Injectable()
export class ActivitiesListener {
  private readonly logger = new Logger(ActivitiesListener.name);

  constructor(private readonly activities: ActivitiesService) {}

  @OnEvent(DOMAIN_EVENTS.CARD_CREATED, LISTENER)
  onCardCreated(event: DomainEventPayloads['card.created']): Promise<void> {
    return this.record(DOMAIN_EVENTS.CARD_CREATED, event, () => cardCreatedActivities(event));
  }

  @OnEvent(DOMAIN_EVENTS.CARD_UPDATED, LISTENER)
  onCardUpdated(event: DomainEventPayloads['card.updated']): Promise<void> {
    return this.record(DOMAIN_EVENTS.CARD_UPDATED, event, () => cardUpdatedActivities(event));
  }

  @OnEvent(DOMAIN_EVENTS.CARD_MOVED, LISTENER)
  onCardMoved(event: DomainEventPayloads['card.moved']): Promise<void> {
    return this.record(DOMAIN_EVENTS.CARD_MOVED, event, () => cardMovedActivities(event));
  }

  @OnEvent(DOMAIN_EVENTS.CARD_DELETED, LISTENER)
  onCardDeleted(event: DomainEventPayloads['card.deleted']): Promise<void> {
    return this.record(DOMAIN_EVENTS.CARD_DELETED, event, () => cardDeletedActivities(event));
  }

  @OnEvent(DOMAIN_EVENTS.CARD_ASSIGNEE_ADDED, LISTENER)
  onAssigneeAdded(event: DomainEventPayloads['card.assignee_added']): Promise<void> {
    return this.record(DOMAIN_EVENTS.CARD_ASSIGNEE_ADDED, event, () =>
      assigneeActivities('CARD_ASSIGNEE_ADDED', event),
    );
  }

  @OnEvent(DOMAIN_EVENTS.CARD_ASSIGNEE_REMOVED, LISTENER)
  onAssigneeRemoved(event: DomainEventPayloads['card.assignee_removed']): Promise<void> {
    return this.record(DOMAIN_EVENTS.CARD_ASSIGNEE_REMOVED, event, () =>
      assigneeActivities('CARD_ASSIGNEE_REMOVED', event),
    );
  }

  @OnEvent(DOMAIN_EVENTS.CARD_LABEL_ADDED, LISTENER)
  onLabelAdded(event: DomainEventPayloads['card.label_added']): Promise<void> {
    return this.record(DOMAIN_EVENTS.CARD_LABEL_ADDED, event, () =>
      labelActivities('CARD_LABEL_ADDED', event),
    );
  }

  @OnEvent(DOMAIN_EVENTS.CARD_LABEL_REMOVED, LISTENER)
  onLabelRemoved(event: DomainEventPayloads['card.label_removed']): Promise<void> {
    return this.record(DOMAIN_EVENTS.CARD_LABEL_REMOVED, event, () =>
      labelActivities('CARD_LABEL_REMOVED', event),
    );
  }

  @OnEvent(DOMAIN_EVENTS.COMMENT_CREATED, LISTENER)
  onCommentCreated(event: DomainEventPayloads['comment.created']): Promise<void> {
    return this.record(DOMAIN_EVENTS.COMMENT_CREATED, event, () => commentCreatedActivities(event));
  }

  @OnEvent(DOMAIN_EVENTS.ATTACHMENT_CREATED, LISTENER)
  onAttachmentCreated(event: DomainEventPayloads['attachment.created']): Promise<void> {
    return this.record(DOMAIN_EVENTS.ATTACHMENT_CREATED, event, () =>
      attachmentCreatedActivities(event),
    );
  }

  @OnEvent(DOMAIN_EVENTS.LIST_CREATED, LISTENER)
  onListCreated(event: DomainEventPayloads['list.created']): Promise<void> {
    return this.record(DOMAIN_EVENTS.LIST_CREATED, event, () => listCreatedActivities(event));
  }

  @OnEvent(DOMAIN_EVENTS.LIST_UPDATED, LISTENER)
  onListUpdated(event: DomainEventPayloads['list.updated']): Promise<void> {
    return this.record(DOMAIN_EVENTS.LIST_UPDATED, event, () => listUpdatedActivities(event));
  }

  @OnEvent(DOMAIN_EVENTS.LIST_DELETED, LISTENER)
  onListDeleted(event: DomainEventPayloads['list.deleted']): Promise<void> {
    return this.record(DOMAIN_EVENTS.LIST_DELETED, event, () => listDeletedActivities(event));
  }

  /** The board id comes from the BoardDto (the event's `boardId` is the same board). */
  @OnEvent(DOMAIN_EVENTS.BOARD_UPDATED, LISTENER)
  onBoardUpdated(event: DomainEventPayloads['board.updated']): Promise<void> {
    return this.record(
      DOMAIN_EVENTS.BOARD_UPDATED,
      event,
      () => boardUpdatedActivities(event),
      event.board.id,
    );
  }

  /** A listener error is logged with the event name + eventId and never rethrown (spec 6.3). */
  private async record(
    name: DomainEventName,
    event: BaseDomainEvent,
    build: () => NewActivity[],
    boardId: string | null = event.boardId,
  ): Promise<void> {
    try {
      if (boardId === null) {
        throw new Error('Board-scoped domain event without boardId');
      }
      const activities = build();
      if (activities.length > 0) {
        await this.activities.record(event, boardId, activities);
      }
    } catch (error) {
      this.logger.error(
        `Activity listener failed event=${name} eventId=${event.eventId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
