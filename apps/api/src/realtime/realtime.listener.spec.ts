import { Logger } from '@nestjs/common';
import type {
  ActivityDto,
  AttachmentDto,
  BoardDto,
  CardSummaryDto,
  CommentDto,
  LabelDto,
  ListDto,
  MemberDto,
  NotificationDto,
  Role,
  ServerToClientEventName,
  ServerToClientPayloads,
  SocketEnvelope,
} from '@taskflow/shared';
import type { BaseDomainEvent } from '../events/domain-events';
import { RealtimeBroadcaster } from './realtime-broadcaster';
import { RealtimeListener } from './realtime.listener';

// ---- fixtures --------------------------------------------------------------------------------

const IDS = {
  actor: '10000000-0000-4000-8000-000000000001',
  other: '10000000-0000-4000-8000-000000000002',
  third: '10000000-0000-4000-8000-000000000003',
  workspace: '20000000-0000-4000-8000-000000000001',
  board: '30000000-0000-4000-8000-000000000001',
  board2: '30000000-0000-4000-8000-000000000002',
  list: '40000000-0000-4000-8000-000000000001',
  list2: '40000000-0000-4000-8000-000000000002',
  card: '50000000-0000-4000-8000-000000000001',
  event: '60000000-0000-4000-8000-000000000001',
  mutation: '70000000-0000-4000-8000-000000000001',
  label: '80000000-0000-4000-8000-000000000001',
  comment: '90000000-0000-4000-8000-000000000001',
  attachment: 'a0000000-0000-4000-8000-000000000001',
  notification: 'b0000000-0000-4000-8000-000000000001',
} as const;

const AT = '2026-12-12T08:30:00.000Z';

function base(boardId: string | null = IDS.board): BaseDomainEvent {
  return {
    eventId: IDS.event,
    actorId: IDS.actor,
    clientMutationId: IDS.mutation,
    workspaceId: IDS.workspace,
    boardId,
    occurredAt: AT,
  };
}

const board: BoardDto = {
  id: IDS.board,
  workspaceId: IDS.workspace,
  title: 'Sprint 12',
  color: 'BLUE',
  createdById: IDS.actor,
  createdAt: AT,
  updatedAt: AT,
};

const list: ListDto = {
  id: IDS.list,
  boardId: IDS.board,
  title: 'Todo',
  color: 'BLUE',
  position: 'a0',
  createdAt: AT,
  updatedAt: AT,
};

const card: CardSummaryDto = {
  id: IDS.card,
  boardId: IDS.board,
  listId: IDS.list,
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

const label: LabelDto = { id: IDS.label, boardId: IDS.board, name: 'Bug', color: 'RED' };

const comment: CommentDto = {
  id: IDS.comment,
  cardId: IDS.card,
  author: { id: IDS.actor, name: 'An', avatarUrl: null },
  body: 'Looks good',
  mentions: [],
  createdAt: AT,
  updatedAt: AT,
};

const attachment: AttachmentDto = {
  id: IDS.attachment,
  cardId: IDS.card,
  fileName: 'spec.pdf',
  mimeType: 'application/pdf',
  sizeBytes: 1024,
  url: 'https://res.cloudinary.com/demo/raw/upload/spec.pdf',
  thumbnailUrl: null,
  resourceType: 'raw',
  uploadedBy: { id: IDS.actor, name: 'An', avatarUrl: null },
  createdAt: AT,
};

const cardRef = {
  id: IDS.card,
  title: 'Login page',
  listId: IDS.list,
  createdById: IDS.actor,
  assigneeIds: [IDS.other],
};

function member(userId: string, role: Role): MemberDto {
  return {
    user: { id: userId, name: 'User', avatarUrl: null, email: 'user@taskflow.test' },
    role,
    joinedAt: AT,
  };
}

/** Envelope expected for `data`, with the board id the event belongs to. */
function envelope<T>(data: T, boardId: string | null = IDS.board): SocketEnvelope<T> {
  return {
    eventId: IDS.event,
    actorId: IDS.actor,
    clientMutationId: IDS.mutation,
    boardId,
    occurredAt: AT,
    data,
  };
}

// ---- recording broadcaster -------------------------------------------------------------------

type Call =
  | { kind: 'board' | 'user'; target: string; event: ServerToClientEventName; envelope: unknown }
  | { kind: 'revoke'; userId: string; workspaceId: string; boardIds: readonly string[] }
  | { kind: 'close'; boardIds: readonly string[] }
  | { kind: 'closeWorkspace'; workspaceId: string; boardIds: readonly string[] };

class RecordingBroadcaster extends RealtimeBroadcaster {
  readonly calls: Call[] = [];
  failOnce = false;

  toBoard<K extends ServerToClientEventName>(
    boardId: string,
    event: K,
    payload: SocketEnvelope<ServerToClientPayloads[K]>,
  ): void {
    this.maybeFail();
    this.calls.push({ kind: 'board', target: boardId, event, envelope: payload });
  }

  toUser<K extends ServerToClientEventName>(
    userId: string,
    event: K,
    payload: SocketEnvelope<ServerToClientPayloads[K]>,
  ): void {
    this.maybeFail();
    this.calls.push({ kind: 'user', target: userId, event, envelope: payload });
  }

  revokeWorkspace(userId: string, workspaceId: string, boardIds: readonly string[]): void {
    this.calls.push({ kind: 'revoke', userId, workspaceId, boardIds });
  }

  closeBoardRooms(boardIds: readonly string[]): void {
    this.calls.push({ kind: 'close', boardIds });
  }

  closeWorkspaceRooms(workspaceId: string, boardIds: readonly string[]): void {
    this.calls.push({ kind: 'closeWorkspace', workspaceId, boardIds });
  }

  private maybeFail(): void {
    if (this.failOnce) {
      this.failOnce = false;
      throw new Error('socket layer down');
    }
  }
}

function setup() {
  const broadcaster = new RecordingBroadcaster();
  const listener = new RealtimeListener(broadcaster);
  return { broadcaster, listener };
}

// ---- tests -----------------------------------------------------------------------------------

describe('RealtimeListener: board room events (spec 9.4)', () => {
  it('board.updated -> board:updated { board }', () => {
    const { broadcaster, listener } = setup();

    listener.onBoardUpdated({
      ...base(),
      board,
      changes: [{ field: 'title', from: 'a', to: 'b' }],
    });

    expect(broadcaster.calls).toEqual([
      { kind: 'board', target: IDS.board, event: 'board:updated', envelope: envelope({ board }) },
    ]);
  });

  it('board.deleted -> board:deleted { boardId } THEN the room is emptied', () => {
    const { broadcaster, listener } = setup();

    listener.onBoardDeleted({
      ...base(),
      board: { id: IDS.board, title: 'Sprint 12' },
      attachments: [{ publicId: 'secret-public-id', resourceType: 'image' }],
    });

    expect(broadcaster.calls).toEqual([
      {
        kind: 'board',
        target: IDS.board,
        event: 'board:deleted',
        envelope: envelope({ boardId: IDS.board }),
      },
      { kind: 'close', boardIds: [IDS.board] },
    ]);
  });

  it('list.created / list.updated / list.moved -> list:* { list }', () => {
    const { broadcaster, listener } = setup();

    listener.onListCreated({ ...base(), list });
    listener.onListUpdated({ ...base(), list, changes: [] });
    listener.onListMoved({ ...base(), list });

    expect(broadcaster.calls).toEqual(
      (['list:created', 'list:updated', 'list:moved'] as const).map((event) => ({
        kind: 'board',
        target: IDS.board,
        event,
        envelope: envelope({ list }),
      })),
    );
  });

  it('list.deleted -> list:deleted { listId } (no card ids, no attachment refs)', () => {
    const { broadcaster, listener } = setup();

    listener.onListDeleted({
      ...base(),
      list: { id: IDS.list, title: 'Todo' },
      cardIds: [IDS.card],
      attachments: [{ publicId: 'secret-public-id', resourceType: 'raw' }],
    });

    expect(broadcaster.calls).toEqual([
      {
        kind: 'board',
        target: IDS.board,
        event: 'list:deleted',
        envelope: envelope({ listId: IDS.list }),
      },
    ]);
  });

  it('card.created -> card:created { card }', () => {
    const { broadcaster, listener } = setup();

    listener.onCardCreated({ ...base(), card, list: { id: IDS.list, title: 'Todo' } });

    expect(broadcaster.calls).toEqual([
      { kind: 'board', target: IDS.board, event: 'card:created', envelope: envelope({ card }) },
    ]);
  });

  it('card.updated -> card:updated { card } without description when it did not change', () => {
    const { broadcaster, listener } = setup();

    listener.onCardUpdated({ ...base(), card, changes: [{ field: 'title', from: 'a', to: 'b' }] });

    expect(broadcaster.calls).toEqual([
      { kind: 'board', target: IDS.board, event: 'card:updated', envelope: envelope({ card }) },
    ]);
  });

  it.each([
    ['a new text', 'New text'],
    ['a cleared description', null],
  ])('card.updated -> card:updated { card, description } for %s', (_label, description) => {
    const { broadcaster, listener } = setup();

    listener.onCardUpdated({ ...base(), card, changes: [], description });

    expect(broadcaster.calls).toEqual([
      {
        kind: 'board',
        target: IDS.board,
        event: 'card:updated',
        envelope: envelope({ card, description }),
      },
    ]);
  });

  it('card.moved -> card:moved { card, fromListId }', () => {
    const { broadcaster, listener } = setup();

    listener.onCardMoved({
      ...base(),
      card,
      fromListId: IDS.list2,
      fromList: { id: IDS.list2, title: 'Doing' },
      toList: { id: IDS.list, title: 'Todo' },
    });

    expect(broadcaster.calls).toEqual([
      {
        kind: 'board',
        target: IDS.board,
        event: 'card:moved',
        envelope: envelope({ card, fromListId: IDS.list2 }),
      },
    ]);
  });

  it('card.deleted -> card:deleted { cardId, listId }', () => {
    const { broadcaster, listener } = setup();

    listener.onCardDeleted({
      ...base(),
      card: { id: IDS.card, title: 'Login page', listId: IDS.list },
      attachments: [],
    });

    expect(broadcaster.calls).toEqual([
      {
        kind: 'board',
        target: IDS.board,
        event: 'card:deleted',
        envelope: envelope({ cardId: IDS.card, listId: IDS.list }),
      },
    ]);
  });

  it('passes a null clientMutationId / actorId through untouched', () => {
    const { broadcaster, listener } = setup();

    listener.onListCreated({ ...base(), actorId: null, clientMutationId: null, list });

    expect(broadcaster.calls[0]).toMatchObject({
      envelope: { actorId: null, clientMutationId: null, eventId: IDS.event },
    });
  });
});

describe('RealtimeListener: card details, labels, comments, attachments (spec 9.4, phase 2)', () => {
  const assignee = { id: IDS.other, name: 'Binh', avatarUrl: null };
  const boardRef = { id: IDS.board, title: 'Sprint 12' };

  it('card.assignee_added / assignee_removed / label_added / label_removed -> card:updated { card }', () => {
    const { broadcaster, listener } = setup();
    const withAssignee = { ...card, assigneeIds: [IDS.other] };
    const withLabel = { ...card, labelIds: [IDS.label] };

    listener.onCardAssigneeAdded({ ...base(), card: withAssignee, assignee, board: boardRef });
    listener.onCardAssigneeRemoved({ ...base(), card, assignee, board: boardRef });
    listener.onCardLabelAdded({ ...base(), card: withLabel, label });
    listener.onCardLabelRemoved({ ...base(), card, label });

    expect(broadcaster.calls).toEqual(
      [withAssignee, card, withLabel, card].map((summary) => ({
        kind: 'board',
        target: IDS.board,
        event: 'card:updated',
        envelope: envelope({ card: summary }),
      })),
    );
  });

  it('checklist.changed -> checklist:changed { cardId, items } (whole checklist)', () => {
    const { broadcaster, listener } = setup();
    const items = [
      {
        id: IDS.label,
        cardId: IDS.card,
        title: 'Write tests',
        done: true,
        position: 'a0',
        createdAt: AT,
        updatedAt: AT,
      },
    ];

    listener.onChecklistChanged({ ...base(), cardId: IDS.card, items });

    expect(broadcaster.calls).toEqual([
      {
        kind: 'board',
        target: IDS.board,
        event: 'checklist:changed',
        envelope: envelope({ cardId: IDS.card, items }),
      },
    ]);
  });

  it('label.created / label.updated -> label:* { label }; label.deleted -> { labelId }', () => {
    const { broadcaster, listener } = setup();

    listener.onLabelCreated({ ...base(), label });
    listener.onLabelUpdated({ ...base(), label: { ...label, name: 'Bugs' } });
    listener.onLabelDeleted({ ...base(), label });

    expect(broadcaster.calls).toEqual([
      { kind: 'board', target: IDS.board, event: 'label:created', envelope: envelope({ label }) },
      {
        kind: 'board',
        target: IDS.board,
        event: 'label:updated',
        envelope: envelope({ label: { ...label, name: 'Bugs' } }),
      },
      {
        kind: 'board',
        target: IDS.board,
        event: 'label:deleted',
        envelope: envelope({ labelId: IDS.label }),
      },
    ]);
  });

  it('comment.created / comment.updated -> comment:* { comment } (no card/board snapshot)', () => {
    const { broadcaster, listener } = setup();

    listener.onCommentCreated({ ...base(), comment, card: cardRef, board: boardRef });
    listener.onCommentUpdated({
      ...base(),
      comment,
      card: cardRef,
      board: boardRef,
      addedMentionIds: [],
    });

    expect(broadcaster.calls).toEqual(
      (['comment:created', 'comment:updated'] as const).map((event) => ({
        kind: 'board',
        target: IDS.board,
        event,
        envelope: envelope({ comment }),
      })),
    );
  });

  it('comment.deleted -> comment:deleted { commentId, cardId }', () => {
    const { broadcaster, listener } = setup();

    listener.onCommentDeleted({ ...base(), commentId: IDS.comment, cardId: IDS.card });

    expect(broadcaster.calls).toEqual([
      {
        kind: 'board',
        target: IDS.board,
        event: 'comment:deleted',
        envelope: envelope({ commentId: IDS.comment, cardId: IDS.card }),
      },
    ]);
  });

  it('attachment.created -> attachment:created { attachment }', () => {
    const { broadcaster, listener } = setup();

    listener.onAttachmentCreated({ ...base(), attachment, card: cardRef });

    expect(broadcaster.calls).toEqual([
      {
        kind: 'board',
        target: IDS.board,
        event: 'attachment:created',
        envelope: envelope({ attachment }),
      },
    ]);
  });

  it('attachment.deleted -> attachment:deleted { attachmentId, cardId } without the Cloudinary ref', () => {
    const { broadcaster, listener } = setup();

    listener.onAttachmentDeleted({
      ...base(),
      attachmentId: IDS.attachment,
      cardId: IDS.card,
      file: { publicId: 'secret-public-id', resourceType: 'raw' },
    });

    expect(broadcaster.calls).toEqual([
      {
        kind: 'board',
        target: IDS.board,
        event: 'attachment:deleted',
        envelope: envelope({ attachmentId: IDS.attachment, cardId: IDS.card }),
      },
    ]);
    expect(JSON.stringify(broadcaster.calls)).not.toContain('secret-public-id');
  });

  it.each([
    ['label.created', (l: RealtimeListener) => l.onLabelCreated({ ...base(null), label })],
    [
      'comment.deleted',
      (l: RealtimeListener) =>
        l.onCommentDeleted({ ...base(null), commentId: IDS.comment, cardId: IDS.card }),
    ],
    [
      'card.label_added',
      (l: RealtimeListener) => l.onCardLabelAdded({ ...base(null), card, label }),
    ],
  ])('%s without boardId is logged and not broadcast', (name, call) => {
    const { broadcaster, listener } = setup();
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    call(listener);

    expect(broadcaster.calls).toEqual([]);
    expect(error).toHaveBeenCalledWith(
      `Realtime broadcast failed event=${name} eventId=${IDS.event}`,
      expect.any(String),
    );
    error.mockRestore();
  });
});

describe('RealtimeListener: notification.created', () => {
  const notification: NotificationDto = {
    id: IDS.notification,
    type: 'CARD_ASSIGNED',
    actor: { id: IDS.actor, name: 'An', avatarUrl: null },
    workspaceId: IDS.workspace,
    boardId: IDS.board,
    cardId: IDS.card,
    data: { cardTitle: 'Login page', boardTitle: 'Sprint 12' },
    readAt: null,
    createdAt: AT,
  };

  it('-> notification:created { notification } to user:{recipientId} only', () => {
    const { broadcaster, listener } = setup();

    listener.onNotificationCreated({
      ...base(),
      recipientId: IDS.other,
      notification,
    });

    expect(broadcaster.calls).toEqual([
      {
        kind: 'user',
        target: IDS.other,
        event: 'notification:created',
        envelope: envelope({ notification }, null),
      },
    ]);
  });
});

describe('RealtimeListener: activity.created (US-ACT-01 AC3)', () => {
  const activity: ActivityDto = {
    id: IDS.notification,
    type: 'CARD_MOVED',
    actor: { id: IDS.actor, name: 'An', avatarUrl: null },
    boardId: IDS.board,
    cardId: IDS.card,
    data: { cardTitle: 'Login page', fromListTitle: 'Todo', toListTitle: 'Done' },
    createdAt: AT,
  };

  it('-> activity:created { activity } to board:{activity.boardId}, envelope passed through', () => {
    const { broadcaster, listener } = setup();

    listener.onActivityCreated({ ...base(), activity });

    expect(broadcaster.calls).toEqual([
      {
        kind: 'board',
        target: IDS.board,
        event: 'activity:created',
        envelope: envelope({ activity }),
      },
    ]);
  });
});

describe('RealtimeListener: user room events (spec 9.4)', () => {
  it('workspace.member_added -> workspace:membership_changed to the added user', () => {
    const { broadcaster, listener } = setup();

    listener.onMemberAdded({ ...base(null), member: member(IDS.other, 'MEMBER') });

    expect(broadcaster.calls).toEqual([
      {
        kind: 'user',
        target: IDS.other,
        event: 'workspace:membership_changed',
        envelope: envelope({ workspaceId: IDS.workspace, role: 'MEMBER' }, null),
      },
    ]);
  });

  it('workspace.member_role_changed -> workspace:membership_changed with the new role', () => {
    const { broadcaster, listener } = setup();

    listener.onMemberRoleChanged({
      ...base(null),
      member: member(IDS.other, 'ADMIN'),
      previousRole: 'MEMBER',
    });

    expect(broadcaster.calls).toEqual([
      {
        kind: 'user',
        target: IDS.other,
        event: 'workspace:membership_changed',
        envelope: envelope({ workspaceId: IDS.workspace, role: 'ADMIN' }, null),
      },
    ]);
  });

  it('workspace.ownership_transferred -> membership_changed to BOTH users', () => {
    const { broadcaster, listener } = setup();

    listener.onOwnershipTransferred({
      ...base(null),
      previousOwnerId: IDS.actor,
      newOwnerId: IDS.other,
      members: [
        member(IDS.actor, 'ADMIN'),
        member(IDS.other, 'OWNER'),
        member(IDS.third, 'MEMBER'),
      ],
    });

    expect(broadcaster.calls).toEqual([
      {
        kind: 'user',
        target: IDS.other,
        event: 'workspace:membership_changed',
        envelope: envelope({ workspaceId: IDS.workspace, role: 'OWNER' }, null),
      },
      {
        kind: 'user',
        target: IDS.actor,
        event: 'workspace:membership_changed',
        envelope: envelope({ workspaceId: IDS.workspace, role: 'ADMIN' }, null),
      },
    ]);
  });

  it.each(['REMOVED', 'LEFT'] as const)(
    'workspace.member_removed (%s) -> rooms left BEFORE workspace:access_revoked',
    (reason) => {
      const { broadcaster, listener } = setup();

      listener.onMemberRemoved({
        ...base(null),
        userId: IDS.other,
        reason,
        boardIds: [IDS.board, IDS.board2],
      });

      expect(broadcaster.calls).toEqual([
        {
          kind: 'revoke',
          userId: IDS.other,
          workspaceId: IDS.workspace,
          boardIds: [IDS.board, IDS.board2],
        },
        {
          kind: 'user',
          target: IDS.other,
          event: 'workspace:access_revoked',
          envelope: envelope({ workspaceId: IDS.workspace, reason }, null),
        },
      ]);
    },
  );

  it('workspace.deleted -> access_revoked WORKSPACE_DELETED to every member, then rooms emptied', () => {
    const { broadcaster, listener } = setup();

    listener.onWorkspaceDeleted({
      ...base(null),
      workspace: { id: IDS.workspace, name: 'Acme' },
      memberUserIds: [IDS.actor, IDS.other, IDS.other],
      boardIds: [IDS.board, IDS.board2],
      attachments: [],
    });

    const revoked = envelope({ workspaceId: IDS.workspace, reason: 'WORKSPACE_DELETED' }, null);
    expect(broadcaster.calls).toEqual([
      { kind: 'user', target: IDS.actor, event: 'workspace:access_revoked', envelope: revoked },
      { kind: 'user', target: IDS.other, event: 'workspace:access_revoked', envelope: revoked },
      { kind: 'closeWorkspace', workspaceId: IDS.workspace, boardIds: [IDS.board, IDS.board2] },
    ]);
  });
});

describe('RealtimeListener: failures', () => {
  it('logs the event name + eventId and never rethrows', () => {
    const { broadcaster, listener } = setup();
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    broadcaster.failOnce = true;

    expect(() => listener.onListCreated({ ...base(), list })).not.toThrow();

    expect(error).toHaveBeenCalledWith(
      `Realtime broadcast failed event=list.created eventId=${IDS.event}`,
      expect.any(String),
    );
    error.mockRestore();
  });

  it('skips a board-scoped event without boardId (logged, nothing emitted)', () => {
    const { broadcaster, listener } = setup();
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    listener.onCardCreated({ ...base(null), card, list: { id: IDS.list, title: 'Todo' } });

    expect(broadcaster.calls).toEqual([]);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
