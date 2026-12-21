import type {
  AttachmentDto,
  BoardDto,
  CardSummaryDto,
  CommentDto,
  LabelDto,
  ListDto,
} from '@taskflow/shared';
import type { BaseDomainEvent } from '../events/domain-events';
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

const IDS = {
  actor: '10000000-0000-4000-8000-000000000001',
  assignee: '10000000-0000-4000-8000-000000000002',
  workspace: '20000000-0000-4000-8000-000000000001',
  board: '30000000-0000-4000-8000-000000000001',
  todo: '40000000-0000-4000-8000-000000000001',
  done: '40000000-0000-4000-8000-000000000002',
  card: '50000000-0000-4000-8000-000000000001',
  card2: '50000000-0000-4000-8000-000000000002',
  event: '60000000-0000-4000-8000-000000000001',
  label: '80000000-0000-4000-8000-000000000001',
  comment: '90000000-0000-4000-8000-000000000001',
  attachment: 'a0000000-0000-4000-8000-000000000001',
} as const;
const AT = '2026-12-14T08:30:00.000Z';

function base(): BaseDomainEvent {
  return {
    eventId: IDS.event,
    actorId: IDS.actor,
    clientMutationId: null,
    workspaceId: IDS.workspace,
    boardId: IDS.board,
    occurredAt: AT,
  };
}

const card: CardSummaryDto = {
  id: IDS.card,
  boardId: IDS.board,
  listId: IDS.done,
  title: 'Login page',
  position: 'a0',
  dueAt: null,
  completedAt: null,
  assigneeIds: [IDS.assignee],
  labelIds: [],
  commentCount: 0,
  attachmentCount: 0,
  checklistTotal: 0,
  checklistDone: 0,
  hasDescription: false,
  createdById: IDS.actor,
  createdAt: AT,
  updatedAt: AT,
};
const cardRef = {
  id: IDS.card,
  title: 'Login page',
  listId: IDS.done,
  createdById: IDS.actor,
  assigneeIds: [IDS.assignee],
};
const list: ListDto = {
  id: IDS.todo,
  boardId: IDS.board,
  title: 'Todo',
  color: 'BLUE',
  position: 'a0',
  createdAt: AT,
  updatedAt: AT,
};
const board: BoardDto = {
  id: IDS.board,
  workspaceId: IDS.workspace,
  title: 'Sprint 13',
  color: 'BLUE',
  createdById: IDS.actor,
  createdAt: AT,
  updatedAt: AT,
};
const label: LabelDto = { id: IDS.label, boardId: IDS.board, name: 'Bug', color: 'RED' };
const assignee = { id: IDS.assignee, name: 'Binh', avatarUrl: null };

describe('activity builders: cards', () => {
  it('card.created -> CARD_CREATED with card and list titles', () => {
    expect(
      cardCreatedActivities({ ...base(), card, list: { id: IDS.todo, title: 'Todo' } }),
    ).toEqual([
      {
        type: 'CARD_CREATED',
        cardId: IDS.card,
        data: { cardTitle: 'Login page', listId: IDS.todo, listTitle: 'Todo' },
      },
    ]);
  });

  it('card.updated title -> CARD_RENAMED with from/to', () => {
    const activities = cardUpdatedActivities({
      ...base(),
      card,
      changes: [{ field: 'title', from: 'Login', to: 'Login page' }],
    });
    expect(activities).toEqual([
      {
        type: 'CARD_RENAMED',
        cardId: IDS.card,
        data: { cardTitle: 'Login page', from: 'Login', to: 'Login page' },
      },
    ]);
  });

  it('card.updated dueAt -> CARD_DUE_CHANGED (set and cleared)', () => {
    const due = '2026-12-20T10:00:00.000Z';
    expect(
      cardUpdatedActivities({
        ...base(),
        card,
        changes: [{ field: 'dueAt', from: null, to: due }],
      }),
    ).toEqual([
      {
        type: 'CARD_DUE_CHANGED',
        cardId: IDS.card,
        data: { cardTitle: 'Login page', from: null, to: due },
      },
    ]);
    expect(
      cardUpdatedActivities({
        ...base(),
        card,
        changes: [{ field: 'dueAt', from: due, to: null }],
      })[0]?.data,
    ).toEqual({ cardTitle: 'Login page', from: due, to: null });
  });

  it('card.updated completed -> CARD_COMPLETED / CARD_REOPENED', () => {
    const completed = cardUpdatedActivities({
      ...base(),
      card,
      changes: [{ field: 'completed', from: false, to: true }],
    });
    const reopened = cardUpdatedActivities({
      ...base(),
      card,
      changes: [{ field: 'completed', from: true, to: false }],
    });
    expect(completed).toEqual([
      { type: 'CARD_COMPLETED', cardId: IDS.card, data: { cardTitle: 'Login page' } },
    ]);
    expect(reopened).toEqual([
      { type: 'CARD_REOPENED', cardId: IDS.card, data: { cardTitle: 'Login page' } },
    ]);
  });

  it('card.updated: one row per logged field, in order; description is not logged', () => {
    const activities = cardUpdatedActivities({
      ...base(),
      card,
      changes: [
        { field: 'title', from: 'Login', to: 'Login page' },
        { field: 'description', from: null, to: 'Spec' },
        { field: 'completed', from: false, to: true },
      ],
      description: 'Spec',
    });
    expect(activities.map((activity) => activity.type)).toEqual(['CARD_RENAMED', 'CARD_COMPLETED']);
  });

  it('card.updated with only a description change -> nothing', () => {
    expect(
      cardUpdatedActivities({
        ...base(),
        card,
        changes: [{ field: 'description', from: 'a', to: 'b' }],
        description: 'b',
      }),
    ).toEqual([]);
  });

  it('card.moved to another list -> CARD_MOVED with both list titles', () => {
    expect(
      cardMovedActivities({
        ...base(),
        card,
        fromListId: IDS.todo,
        fromList: { id: IDS.todo, title: 'Todo' },
        toList: { id: IDS.done, title: 'Done' },
      }),
    ).toEqual([
      {
        type: 'CARD_MOVED',
        cardId: IDS.card,
        data: {
          cardTitle: 'Login page',
          fromListId: IDS.todo,
          fromListTitle: 'Todo',
          toListId: IDS.done,
          toListTitle: 'Done',
        },
      },
    ]);
  });

  it('card.moved inside the same list -> nothing (US-ACT-01 AC2)', () => {
    expect(
      cardMovedActivities({
        ...base(),
        card,
        fromListId: IDS.done,
        fromList: { id: IDS.done, title: 'Done' },
        toList: { id: IDS.done, title: 'Done' },
      }),
    ).toEqual([]);
  });

  it('card.deleted -> CARD_DELETED with cardId null and the title snapshot', () => {
    expect(
      cardDeletedActivities({
        ...base(),
        card: { id: IDS.card, title: 'Login page', listId: IDS.done },
        attachments: [],
      }),
    ).toEqual([{ type: 'CARD_DELETED', cardId: null, data: { cardTitle: 'Login page' } }]);
  });

  it('assignee added / removed -> CARD_ASSIGNEE_* with the assignee name', () => {
    const event = { ...base(), card, assignee, board: { id: IDS.board, title: 'Sprint 13' } };
    const expected = {
      cardId: IDS.card,
      data: { cardTitle: 'Login page', assigneeId: IDS.assignee, assigneeName: 'Binh' },
    };
    expect(assigneeActivities('CARD_ASSIGNEE_ADDED', event)).toEqual([
      { type: 'CARD_ASSIGNEE_ADDED', ...expected },
    ]);
    expect(assigneeActivities('CARD_ASSIGNEE_REMOVED', event)).toEqual([
      { type: 'CARD_ASSIGNEE_REMOVED', ...expected },
    ]);
  });

  it('label added / removed -> CARD_LABEL_* with label name and colour', () => {
    const event = { ...base(), card, label };
    const expected = {
      cardId: IDS.card,
      data: { cardTitle: 'Login page', labelId: IDS.label, labelName: 'Bug', labelColor: 'RED' },
    };
    expect(labelActivities('CARD_LABEL_ADDED', event)).toEqual([
      { type: 'CARD_LABEL_ADDED', ...expected },
    ]);
    expect(labelActivities('CARD_LABEL_REMOVED', event)).toEqual([
      { type: 'CARD_LABEL_REMOVED', ...expected },
    ]);
  });

  it('comment.created -> COMMENT_ADDED (no comment body stored)', () => {
    const comment: CommentDto = {
      id: IDS.comment,
      cardId: IDS.card,
      author: { id: IDS.actor, name: 'An', avatarUrl: null },
      body: 'Secret plans',
      mentions: [],
      createdAt: AT,
      updatedAt: AT,
    };
    const activities = commentCreatedActivities({
      ...base(),
      comment,
      card: cardRef,
      board: { id: IDS.board, title: 'Sprint 13' },
    });
    expect(activities).toEqual([
      {
        type: 'COMMENT_ADDED',
        cardId: IDS.card,
        data: { cardTitle: 'Login page', commentId: IDS.comment },
      },
    ]);
  });

  it('attachment.created -> ATTACHMENT_ADDED with the file name', () => {
    const attachment: AttachmentDto = {
      id: IDS.attachment,
      cardId: IDS.card,
      fileName: 'mockup.png',
      mimeType: 'image/png',
      sizeBytes: 1024,
      url: 'https://res.cloudinary.com/demo/image/upload/mockup.png',
      thumbnailUrl: null,
      resourceType: 'image',
      uploadedBy: null,
      createdAt: AT,
    };
    expect(attachmentCreatedActivities({ ...base(), attachment, card: cardRef })).toEqual([
      {
        type: 'ATTACHMENT_ADDED',
        cardId: IDS.card,
        data: { cardTitle: 'Login page', attachmentId: IDS.attachment, fileName: 'mockup.png' },
      },
    ]);
  });
});

describe('activity builders: lists and board', () => {
  it('list.created -> LIST_CREATED (cardId null)', () => {
    expect(listCreatedActivities({ ...base(), list })).toEqual([
      { type: 'LIST_CREATED', cardId: null, data: { listId: IDS.todo, listTitle: 'Todo' } },
    ]);
  });

  it('list.updated title -> LIST_RENAMED with from/to', () => {
    expect(
      listUpdatedActivities({
        ...base(),
        list: { ...list, title: 'Backlog' },
        changes: [{ field: 'title', from: 'Todo', to: 'Backlog' }],
      }),
    ).toEqual([
      {
        type: 'LIST_RENAMED',
        cardId: null,
        data: { listId: IDS.todo, listTitle: 'Backlog', from: 'Todo', to: 'Backlog' },
      },
    ]);
  });

  it('list.updated without a title change -> nothing', () => {
    expect(listUpdatedActivities({ ...base(), list, changes: [] })).toEqual([]);
  });

  it('list.deleted -> LIST_DELETED with the number of deleted cards', () => {
    expect(
      listDeletedActivities({
        ...base(),
        list: { id: IDS.todo, title: 'Todo' },
        cardIds: [IDS.card, IDS.card2],
        attachments: [],
      }),
    ).toEqual([
      {
        type: 'LIST_DELETED',
        cardId: null,
        data: { listId: IDS.todo, listTitle: 'Todo', cardCount: 2 },
      },
    ]);
  });

  it('board.updated title -> BOARD_RENAMED; colour only -> nothing', () => {
    expect(
      boardUpdatedActivities({
        ...base(),
        board,
        changes: [
          { field: 'title', from: 'Sprint 12', to: 'Sprint 13' },
          { field: 'color', from: 'RED', to: 'BLUE' },
        ],
      }),
    ).toEqual([
      { type: 'BOARD_RENAMED', cardId: null, data: { from: 'Sprint 12', to: 'Sprint 13' } },
    ]);
    expect(
      boardUpdatedActivities({
        ...base(),
        board,
        changes: [{ field: 'color', from: 'RED', to: 'BLUE' }],
      }),
    ).toEqual([]);
  });
});
