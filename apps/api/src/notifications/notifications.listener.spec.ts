import { Logger } from '@nestjs/common';
import type { CardSummaryDto, CommentDto, InvitationDto } from '@taskflow/shared';
import type { BaseDomainEvent } from '../events/domain-events';
import type { PrismaService } from '../prisma/prisma.service';
import { NotificationsListener } from './notifications.listener';
import type { NewNotification, NotificationsService } from './notifications.service';

const IDS = {
  actor: '10000000-0000-4000-8000-000000000001',
  assignee: '10000000-0000-4000-8000-000000000002',
  creator: '10000000-0000-4000-8000-000000000003',
  former: '10000000-0000-4000-8000-000000000004',
  workspace: '20000000-0000-4000-8000-000000000001',
  board: '30000000-0000-4000-8000-000000000001',
  list: '40000000-0000-4000-8000-000000000001',
  card: '50000000-0000-4000-8000-000000000001',
  event: '60000000-0000-4000-8000-000000000001',
  mutation: '70000000-0000-4000-8000-000000000001',
  comment: '80000000-0000-4000-8000-000000000001',
  invitation: '90000000-0000-4000-8000-000000000001',
  invitation2: '90000000-0000-4000-8000-000000000002',
} as const;
const AT = '2026-12-12T08:30:00.000Z';

function base(): BaseDomainEvent {
  return {
    eventId: IDS.event,
    actorId: IDS.actor,
    clientMutationId: IDS.mutation,
    workspaceId: IDS.workspace,
    boardId: IDS.board,
    occurredAt: AT,
  };
}

const card: CardSummaryDto = {
  id: IDS.card,
  boardId: IDS.board,
  listId: IDS.list,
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
  createdById: IDS.creator,
  createdAt: AT,
  updatedAt: AT,
};
const board = { id: IDS.board, title: 'Sprint 12' };

function setup(memberIds: string[] = [IDS.actor, IDS.assignee, IDS.creator]) {
  const created: NewNotification[][] = [];
  const service = {
    currentMemberIds: jest.fn((_workspaceId: string, ids: readonly string[]) =>
      Promise.resolve(new Set(ids.filter((id) => memberIds.includes(id)))),
    ),
    createMany: jest.fn((_source: unknown, rows: readonly NewNotification[]) => {
      created.push([...rows]);
      return Promise.resolve([]);
    }),
  };
  const prisma = {
    user: { findUnique: jest.fn() },
    workspaceInvitation: { findMany: jest.fn() },
    notification: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const listener = new NotificationsListener(
    prisma as unknown as PrismaService,
    service as unknown as NotificationsService,
  );
  return { listener, service, prisma, created };
}

describe('NotificationsListener: card.assignee_added -> CARD_ASSIGNED', () => {
  const assignee = { id: IDS.assignee, name: 'Binh', avatarUrl: null };

  it('notifies the assignee with the card/board snapshot', async () => {
    const { listener, service, created } = setup();

    await listener.onAssigneeAdded({ ...base(), card, assignee, board });

    expect(service.createMany).toHaveBeenCalledWith(
      expect.objectContaining({ clientMutationId: IDS.mutation }),
      expect.any(Array),
    );
    expect(created).toEqual([
      [
        {
          userId: IDS.assignee,
          type: 'CARD_ASSIGNED',
          actorId: IDS.actor,
          workspaceId: IDS.workspace,
          boardId: IDS.board,
          cardId: IDS.card,
          data: { cardTitle: 'Login page', boardTitle: 'Sprint 12' },
        },
      ],
    ]);
  });

  it('self-assignment creates nothing and skips the DB', async () => {
    const { listener, service } = setup();

    await listener.onAssigneeAdded({
      ...base(),
      card,
      assignee: { ...assignee, id: IDS.actor },
      board,
    });

    expect(service.currentMemberIds).not.toHaveBeenCalled();
    expect(service.createMany).not.toHaveBeenCalled();
  });

  it('an assignee removed from the workspace meanwhile gets nothing', async () => {
    const { listener, created } = setup([IDS.actor]);

    await listener.onAssigneeAdded({ ...base(), card, assignee, board });

    expect(created).toEqual([[]]);
  });
});

describe('NotificationsListener: comment.created -> COMMENT_ADDED', () => {
  const comment: CommentDto = {
    id: IDS.comment,
    cardId: IDS.card,
    author: { id: IDS.actor, name: 'An', avatarUrl: null },
    body: `Please check\n${'x'.repeat(300)}`,
    mentions: [],
    createdAt: AT,
    updatedAt: AT,
  };

  it('assignees + creator minus the author, current members only, with an excerpt', async () => {
    const { listener, created, service } = setup([IDS.actor, IDS.assignee, IDS.creator]);

    await listener.onCommentCreated({
      ...base(),
      comment,
      card: {
        id: IDS.card,
        title: 'Login page',
        listId: IDS.list,
        createdById: IDS.creator,
        assigneeIds: [IDS.assignee, IDS.actor, IDS.former],
      },
      board,
    });

    expect(service.currentMemberIds).toHaveBeenCalledWith(IDS.workspace, [
      IDS.assignee,
      IDS.former,
      IDS.creator,
    ]);
    const rows = created[0] ?? [];
    expect(rows.map((row) => row.userId)).toEqual([IDS.assignee, IDS.creator]);
    for (const row of rows) {
      expect(row).toMatchObject({
        type: 'COMMENT_ADDED',
        actorId: IDS.actor,
        boardId: IDS.board,
        cardId: IDS.card,
        data: { cardTitle: 'Login page', boardTitle: 'Sprint 12', commentId: IDS.comment },
      });
      const excerpt = (row.data as { commentExcerpt: string }).commentExcerpt;
      expect(excerpt.startsWith('Please check x')).toBe(true);
      expect(Array.from(excerpt).length).toBeLessThanOrEqual(140);
    }
  });

  it('the author commenting on their own unassigned card notifies nobody (no DB call)', async () => {
    const { listener, service } = setup();

    await listener.onCommentCreated({
      ...base(),
      comment,
      card: {
        id: IDS.card,
        title: 'Login page',
        listId: IDS.list,
        createdById: IDS.actor,
        assigneeIds: [],
      },
      board,
    });

    expect(service.currentMemberIds).not.toHaveBeenCalled();
    expect(service.createMany).not.toHaveBeenCalled();
  });
});

describe('NotificationsListener: mentions -> MENTIONED (US-CARD-07 AC3)', () => {
  const user = (id: string) => ({ id, name: 'User', avatarUrl: null });
  const comment: CommentDto = {
    id: IDS.comment,
    cardId: IDS.card,
    author: user(IDS.actor),
    body: '@Binh please check',
    mentions: [],
    createdAt: AT,
    updatedAt: AT,
  };
  const cardRef = {
    id: IDS.card,
    title: 'Login page',
    listId: IDS.list,
    createdById: IDS.creator,
    assigneeIds: [IDS.assignee],
  };
  const summary = (rows: NewNotification[] | undefined) =>
    rows?.map((row) => [row.type, row.userId]);

  it('comment.created: the mentioned assignee gets MENTIONED only, the others COMMENT_ADDED', async () => {
    const { listener, created } = setup();
    await listener.onCommentCreated({
      ...base(),
      comment: { ...comment, mentions: [user(IDS.assignee), user(IDS.actor), user(IDS.former)] },
      card: cardRef,
      board,
    });
    expect(created).toHaveLength(1);
    expect(summary(created[0])).toEqual([
      ['MENTIONED', IDS.assignee],
      ['COMMENT_ADDED', IDS.creator],
    ]);
    expect(created[0]?.[0]).toEqual({
      userId: IDS.assignee,
      type: 'MENTIONED',
      actorId: IDS.actor,
      workspaceId: IDS.workspace,
      boardId: IDS.board,
      cardId: IDS.card,
      data: {
        cardTitle: 'Login page',
        boardTitle: 'Sprint 12',
        commentId: IDS.comment,
        commentExcerpt: '@Binh please check',
      },
    });
  });

  it('comment.updated: only newly mentioned members, nobody gets COMMENT_ADDED', async () => {
    const { listener, created } = setup();
    await listener.onCommentUpdated({
      ...base(),
      comment: { ...comment, mentions: [user(IDS.assignee), user(IDS.creator)] },
      card: cardRef,
      board,
      addedMentionIds: [IDS.creator, IDS.actor],
    });
    expect(created.map(summary)).toEqual([[['MENTIONED', IDS.creator]]]);
  });

  it('comment.updated without a new mention does not touch the database', async () => {
    const { listener, service } = setup();
    await listener.onCommentUpdated({
      ...base(),
      comment: { ...comment, mentions: [user(IDS.assignee)] },
      card: cardRef,
      board,
      addedMentionIds: [],
    });
    expect(service.currentMemberIds).not.toHaveBeenCalled();
    expect(service.createMany).not.toHaveBeenCalled();
  });
});

describe('NotificationsListener: invitations -> WORKSPACE_INVITED', () => {
  const invitation: InvitationDto = {
    id: IDS.invitation,
    workspaceId: IDS.workspace,
    email: 'binh@taskflow.test',
    role: 'MEMBER',
    status: 'PENDING',
    expiresAt: AT,
    createdAt: AT,
    invitedBy: { id: IDS.actor, name: 'An', avatarUrl: null },
  };

  it('invitation.created notifies the existing account of that e-mail', async () => {
    const { listener, prisma, created } = setup();
    prisma.user.findUnique.mockResolvedValue({ id: IDS.assignee });

    await listener.onInvitationCreated({
      ...base(),
      boardId: null,
      invitation,
      workspaceName: 'Acme',
      inviterName: 'An',
      role: 'MEMBER',
      inviteUrl: 'http://localhost:5173/invite/token',
    });

    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { email: 'binh@taskflow.test' },
      select: { id: true },
    });
    expect(created).toEqual([
      [
        {
          userId: IDS.assignee,
          type: 'WORKSPACE_INVITED',
          actorId: IDS.actor,
          workspaceId: IDS.workspace,
          boardId: null,
          cardId: null,
          data: {
            workspaceName: 'Acme',
            invitationId: IDS.invitation,
            role: 'MEMBER',
            inviterName: 'An',
          },
        },
      ],
    ]);
  });

  it('invitation.created for an e-mail without account creates nothing', async () => {
    const { listener, prisma, service } = setup();
    prisma.user.findUnique.mockResolvedValue(null);

    await listener.onInvitationCreated({
      ...base(),
      boardId: null,
      invitation,
      workspaceName: 'Acme',
      inviterName: 'An',
      role: 'MEMBER',
      inviteUrl: 'http://localhost:5173/invite/token',
    });

    expect(service.createMany).not.toHaveBeenCalled();
  });

  it('invitation.created is not notified twice for the same invitation', async () => {
    const { listener, prisma, service } = setup();
    prisma.user.findUnique.mockResolvedValue({ id: IDS.assignee });
    prisma.notification.findMany.mockResolvedValue([{ data: { invitationId: IDS.invitation } }]);

    await listener.onInvitationCreated({
      ...base(),
      boardId: null,
      invitation,
      workspaceName: 'Acme',
      inviterName: 'An',
      role: 'MEMBER',
      inviteUrl: 'http://localhost:5173/invite/token',
    });

    expect(service.createMany).not.toHaveBeenCalled();
  });

  it('user.registered turns every pending invitation into a notification from its inviter', async () => {
    const { listener, prisma, created } = setup();
    prisma.workspaceInvitation.findMany.mockResolvedValue([
      {
        id: IDS.invitation,
        role: 'ADMIN',
        workspaceId: IDS.workspace,
        invitedById: IDS.actor,
        workspace: { name: 'Acme' },
        invitedBy: { name: 'An' },
      },
      {
        id: IDS.invitation2,
        role: 'MEMBER',
        workspaceId: IDS.workspace,
        invitedById: null,
        workspace: { name: 'Beta' },
        invitedBy: null,
      },
    ]);
    // The first one was already notified (invite raced with the registration).
    prisma.notification.findMany.mockResolvedValue([{ data: { invitationId: IDS.invitation } }]);

    await listener.onUserRegistered({
      eventId: IDS.event,
      actorId: IDS.assignee,
      clientMutationId: null,
      workspaceId: null,
      boardId: null,
      occurredAt: AT,
      user: { id: IDS.assignee, email: 'binh@taskflow.test', name: 'Binh' },
      via: 'PASSWORD',
    });

    expect(prisma.workspaceInvitation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ email: 'binh@taskflow.test', status: 'PENDING' }),
      }),
    );
    expect(created).toEqual([
      [
        {
          userId: IDS.assignee,
          type: 'WORKSPACE_INVITED',
          actorId: null,
          workspaceId: IDS.workspace,
          boardId: null,
          cardId: null,
          data: {
            workspaceName: 'Beta',
            invitationId: IDS.invitation2,
            role: 'MEMBER',
            inviterName: null,
          },
        },
      ],
    ]);
  });
});

describe('NotificationsListener: card.due_soon -> CARD_DUE_SOON', () => {
  const dueAt = '2026-12-13T08:30:00.000Z';

  function dueSoon(assigneeIds: string[], createdById: string | null) {
    return {
      ...base(),
      actorId: null,
      clientMutationId: null,
      card: {
        id: IDS.card,
        title: 'Login page',
        listId: IDS.list,
        createdById,
        assigneeIds,
        dueAt,
      },
      board,
    };
  }

  it('each assignee once, not the creator', async () => {
    const { listener, created } = setup();

    await listener.onCardDueSoon(dueSoon([IDS.assignee, IDS.actor], IDS.creator));

    expect(created[0]?.map((row) => row.userId)).toEqual([IDS.assignee, IDS.actor]);
    expect(created[0]?.[0]).toEqual({
      userId: IDS.assignee,
      type: 'CARD_DUE_SOON',
      actorId: null,
      workspaceId: IDS.workspace,
      boardId: IDS.board,
      cardId: IDS.card,
      data: { cardTitle: 'Login page', boardTitle: 'Sprint 12', dueAt },
    });
  });

  it('the creator when there is no assignee and they are still a member', async () => {
    const { listener, created } = setup();

    await listener.onCardDueSoon(dueSoon([], IDS.creator));

    expect(created[0]?.map((row) => row.userId)).toEqual([IDS.creator]);
  });

  it('nobody when the creator left', async () => {
    const { listener, created } = setup([IDS.actor]);

    await listener.onCardDueSoon(dueSoon([], IDS.creator));

    expect(created).toEqual([[]]);
  });
});

describe('NotificationsListener: failures', () => {
  it('logs the event name + eventId and never rethrows', async () => {
    const { listener, service } = setup();
    service.currentMemberIds.mockRejectedValueOnce(new Error('db down'));
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    await expect(
      listener.onAssigneeAdded({
        ...base(),
        card,
        assignee: { id: IDS.assignee, name: 'Binh', avatarUrl: null },
        board,
      }),
    ).resolves.toBeUndefined();

    expect(error).toHaveBeenCalledWith(
      `Notification listener failed event=card.assignee_added eventId=${IDS.event}`,
      expect.any(String),
    );
    error.mockRestore();
  });
});
