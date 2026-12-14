import type { DomainEventPayloads, FieldChange } from '../events/domain-events';
import type { NewActivity } from './activity-data';

/**
 * Pure mapping domain event -> activity rows (US-ACT-01 AC2). No I/O: everything comes from the
 * event payload (spec 6.3: `changes`, `fromList`/`toList`, snapshots), so nothing is re-queried
 * and a row describes exactly what was committed.
 */

export function cardCreatedActivities(event: DomainEventPayloads['card.created']): NewActivity[] {
  return [
    {
      type: 'CARD_CREATED',
      cardId: event.card.id,
      data: { cardTitle: event.card.title, listId: event.list.id, listTitle: event.list.title },
    },
  ];
}

/**
 * One PATCH can change several fields: one row per field that has an activity type. The rows of
 * one event share `createdAt` (the event's `occurredAt`) and the feed orders ties by `id`
 * (random UUID), so their relative order in the feed is not the order of `changes`. A
 * description change is not logged (not in US-ACT-01 AC2).
 */
export function cardUpdatedActivities(event: DomainEventPayloads['card.updated']): NewActivity[] {
  const cardId = event.card.id;
  const cardTitle = event.card.title;
  const activities: NewActivity[] = [];
  for (const change of event.changes) {
    switch (change.field) {
      case 'title': {
        const from = stringOrNull(change.from);
        const to = stringOrNull(change.to) ?? cardTitle;
        if (from !== null) {
          activities.push({ type: 'CARD_RENAMED', cardId, data: { cardTitle: to, from, to } });
        }
        break;
      }
      case 'dueAt':
        activities.push({
          type: 'CARD_DUE_CHANGED',
          cardId,
          data: { cardTitle, from: stringOrNull(change.from), to: stringOrNull(change.to) },
        });
        break;
      case 'completed':
        activities.push({
          type: completedTo(change) ? 'CARD_COMPLETED' : 'CARD_REOPENED',
          cardId,
          data: { cardTitle },
        });
        break;
      default:
        break;
    }
  }
  return activities;
}

/** A reorder inside the same list is noise and is not logged (US-ACT-01 AC2). */
export function cardMovedActivities(event: DomainEventPayloads['card.moved']): NewActivity[] {
  if (event.fromList.id === event.toList.id) {
    return [];
  }
  return [
    {
      type: 'CARD_MOVED',
      cardId: event.card.id,
      data: {
        cardTitle: event.card.title,
        fromListId: event.fromList.id,
        fromListTitle: event.fromList.title,
        toListId: event.toList.id,
        toListTitle: event.toList.title,
      },
    },
  ];
}

/** The card row is already gone (event after commit), so `cardId` must be null (FK). */
export function cardDeletedActivities(event: DomainEventPayloads['card.deleted']): NewActivity[] {
  return [{ type: 'CARD_DELETED', cardId: null, data: { cardTitle: event.card.title } }];
}

export function assigneeActivities(
  type: 'CARD_ASSIGNEE_ADDED' | 'CARD_ASSIGNEE_REMOVED',
  event: DomainEventPayloads['card.assignee_added' | 'card.assignee_removed'],
): NewActivity[] {
  return [
    {
      type,
      cardId: event.card.id,
      data: {
        cardTitle: event.card.title,
        assigneeId: event.assignee.id,
        assigneeName: event.assignee.name,
      },
    },
  ];
}

export function labelActivities(
  type: 'CARD_LABEL_ADDED' | 'CARD_LABEL_REMOVED',
  event: DomainEventPayloads['card.label_added' | 'card.label_removed'],
): NewActivity[] {
  return [
    {
      type,
      cardId: event.card.id,
      data: {
        cardTitle: event.card.title,
        labelId: event.label.id,
        labelName: event.label.name,
        labelColor: event.label.color,
      },
    },
  ];
}

export function commentCreatedActivities(
  event: DomainEventPayloads['comment.created'],
): NewActivity[] {
  return [
    {
      type: 'COMMENT_ADDED',
      cardId: event.card.id,
      data: { cardTitle: event.card.title, commentId: event.comment.id },
    },
  ];
}

export function attachmentCreatedActivities(
  event: DomainEventPayloads['attachment.created'],
): NewActivity[] {
  return [
    {
      type: 'ATTACHMENT_ADDED',
      cardId: event.card.id,
      data: {
        cardTitle: event.card.title,
        attachmentId: event.attachment.id,
        fileName: event.attachment.fileName,
      },
    },
  ];
}

export function listCreatedActivities(event: DomainEventPayloads['list.created']): NewActivity[] {
  return [
    {
      type: 'LIST_CREATED',
      cardId: null,
      data: { listId: event.list.id, listTitle: event.list.title },
    },
  ];
}

/** Only a title change is logged (a list has no other editable field today). */
export function listUpdatedActivities(event: DomainEventPayloads['list.updated']): NewActivity[] {
  const change = event.changes.find((candidate) => candidate.field === 'title');
  const from = change ? stringOrNull(change.from) : null;
  if (!change || from === null) {
    return [];
  }
  const to = stringOrNull(change.to) ?? event.list.title;
  return [
    {
      type: 'LIST_RENAMED',
      cardId: null,
      data: { listId: event.list.id, listTitle: to, from, to },
    },
  ];
}

export function listDeletedActivities(event: DomainEventPayloads['list.deleted']): NewActivity[] {
  return [
    {
      type: 'LIST_DELETED',
      cardId: null,
      data: {
        listId: event.list.id,
        listTitle: event.list.title,
        cardCount: new Set(event.cardIds).size,
      },
    },
  ];
}

/** Only a rename is logged; a colour change is not an activity type (US-ACT-01 AC2). */
export function boardUpdatedActivities(event: DomainEventPayloads['board.updated']): NewActivity[] {
  const change = event.changes.find((candidate) => candidate.field === 'title');
  const from = change ? stringOrNull(change.from) : null;
  if (!change || from === null) {
    return [];
  }
  const to = stringOrNull(change.to) ?? event.board.title;
  return [{ type: 'BOARD_RENAMED', cardId: null, data: { from, to } }];
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

/** `completed` changes carry booleans; anything unexpected falls back to "reopened" = false. */
function completedTo(change: FieldChange): boolean {
  return change.to === true;
}
