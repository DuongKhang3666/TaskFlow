import { Logger } from '@nestjs/common';
import type { BoardDto, CardSummaryDto, ListDto } from '@taskflow/shared';
import type { BaseDomainEvent } from '../events/domain-events';
import { ActivitiesListener } from './activities.listener';
import type { ActivitiesService } from './activities.service';
import type { NewActivity } from './activity-data';

const IDS = {
  actor: '10000000-0000-4000-8000-000000000001',
  workspace: '20000000-0000-4000-8000-000000000001',
  board: '30000000-0000-4000-8000-000000000001',
  todo: '40000000-0000-4000-8000-000000000001',
  done: '40000000-0000-4000-8000-000000000002',
  card: '50000000-0000-4000-8000-000000000001',
  event: '60000000-0000-4000-8000-000000000001',
} as const;
const AT = '2026-12-14T08:30:00.000Z';

function base(boardId: string | null = IDS.board): BaseDomainEvent {
  return {
    eventId: IDS.event,
    actorId: IDS.actor,
    clientMutationId: null,
    workspaceId: IDS.workspace,
    boardId,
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
  assigneeIds: [],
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

function setup() {
  const recorded: Array<{ boardId: string; activities: NewActivity[] }> = [];
  const service = {
    record: jest.fn((_event: unknown, boardId: string, activities: readonly NewActivity[]) => {
      recorded.push({ boardId, activities: [...activities] });
      return Promise.resolve([]);
    }),
  };
  const listener = new ActivitiesListener(service as unknown as ActivitiesService);
  return { listener, service, recorded };
}

describe('ActivitiesListener', () => {
  it('records the built rows on the event board', async () => {
    const { listener, service, recorded } = setup();
    const event = { ...base(), card, list: { id: IDS.todo, title: 'Todo' } };

    await listener.onCardCreated(event);

    expect(service.record).toHaveBeenCalledWith(event, IDS.board, expect.any(Array));
    expect(recorded).toEqual([
      {
        boardId: IDS.board,
        activities: [
          {
            type: 'CARD_CREATED',
            cardId: IDS.card,
            data: { cardTitle: 'Login page', listId: IDS.todo, listTitle: 'Todo' },
          },
        ],
      },
    ]);
  });

  it('a same-list move writes nothing (no insert at all)', async () => {
    const { listener, service } = setup();

    await listener.onCardMoved({
      ...base(),
      card,
      fromListId: IDS.done,
      fromList: { id: IDS.done, title: 'Done' },
      toList: { id: IDS.done, title: 'Done' },
    });

    expect(service.record).not.toHaveBeenCalled();
  });

  it('board.updated uses the BoardDto id', async () => {
    const { listener, recorded } = setup();

    await listener.onBoardUpdated({
      ...base(),
      board,
      changes: [{ field: 'title', from: 'Sprint 12', to: 'Sprint 13' }],
    });

    expect(recorded).toEqual([
      {
        boardId: IDS.board,
        activities: [
          { type: 'BOARD_RENAMED', cardId: null, data: { from: 'Sprint 12', to: 'Sprint 13' } },
        ],
      },
    ]);
  });

  it('wires every activity source event (US-ACT-01 AC2)', async () => {
    const { listener, recorded } = setup();
    const label = { id: IDS.card, boardId: IDS.board, name: 'Bug', color: 'RED' as const };
    const assignee = { id: IDS.actor, name: 'An', avatarUrl: null };
    const boardRef = { id: IDS.board, title: 'Sprint 13' };
    const cardRef = {
      id: IDS.card,
      title: 'Login page',
      listId: IDS.done,
      createdById: null,
      assigneeIds: [],
    };

    await listener.onCardUpdated({
      ...base(),
      card,
      changes: [{ field: 'completed', from: false, to: true }],
    });
    await listener.onCardDeleted({
      ...base(),
      card: { id: IDS.card, title: 'Login page', listId: IDS.done },
      attachments: [],
    });
    await listener.onAssigneeAdded({ ...base(), card, assignee, board: boardRef });
    await listener.onAssigneeRemoved({ ...base(), card, assignee, board: boardRef });
    await listener.onLabelAdded({ ...base(), card, label });
    await listener.onLabelRemoved({ ...base(), card, label });
    await listener.onCommentCreated({
      ...base(),
      comment: {
        id: IDS.event,
        cardId: IDS.card,
        author: assignee,
        body: 'hi',
        mentions: [],
        createdAt: AT,
        updatedAt: AT,
      },
      card: cardRef,
      board: boardRef,
    });
    await listener.onAttachmentCreated({
      ...base(),
      attachment: {
        id: IDS.event,
        cardId: IDS.card,
        fileName: 'a.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1,
        url: 'https://res.cloudinary.com/demo/raw/upload/a.pdf',
        thumbnailUrl: null,
        resourceType: 'raw',
        uploadedBy: null,
        createdAt: AT,
      },
      card: cardRef,
    });
    await listener.onListCreated({ ...base(), list });
    await listener.onListUpdated({
      ...base(),
      list,
      changes: [{ field: 'title', from: 'Backlog', to: 'Todo' }],
    });
    await listener.onListDeleted({
      ...base(),
      list: { id: IDS.todo, title: 'Todo' },
      cardIds: [],
      attachments: [],
    });

    expect(recorded.flatMap((entry) => entry.activities.map((activity) => activity.type))).toEqual([
      'CARD_COMPLETED',
      'CARD_DELETED',
      'CARD_ASSIGNEE_ADDED',
      'CARD_ASSIGNEE_REMOVED',
      'CARD_LABEL_ADDED',
      'CARD_LABEL_REMOVED',
      'COMMENT_ADDED',
      'ATTACHMENT_ADDED',
      'LIST_CREATED',
      'LIST_RENAMED',
      'LIST_DELETED',
    ]);
  });

  it('logs the event name + eventId and never rethrows', async () => {
    const { listener, service } = setup();
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    service.record.mockRejectedValueOnce(new Error('db down'));

    await expect(listener.onListCreated({ ...base(), list })).resolves.toBeUndefined();

    expect(error).toHaveBeenCalledWith(
      `Activity listener failed event=list.created eventId=${IDS.event}`,
      expect.any(String),
    );
    error.mockRestore();
  });

  it('a board-scoped event without boardId is logged and skipped', async () => {
    const { listener, service } = setup();
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    await listener.onListCreated({ ...base(null), list });

    expect(service.record).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });
});
