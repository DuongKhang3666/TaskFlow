import { ErrorCode, type Role } from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import type { MutationContext } from '../common/decorators/mutation-context';
import { AppError } from '../common/errors/app-error';
import { encodeCursor } from '../common/pagination/cursor';
import type { DomainEvents } from '../events/domain-events.service';
import type { PrismaService } from '../prisma/prisma.service';
import { CommentsService } from './comments.service';

const WS = '22222222-2222-4222-8222-222222222222';
const BOARD = '33333333-3333-4333-8333-333333333333';
const LIST = '44444444-4444-4444-8444-444444444444';
const CARD = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const COMMENT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ACTOR = '11111111-1111-4111-8111-111111111111';
const OTHER = '55555555-5555-4555-8555-555555555555';
const THIRD = '66666666-6666-4666-8666-666666666666';
const CTX: MutationContext = {
  actorId: ACTOR,
  clientMutationId: '77777777-7777-4777-8777-777777777777',
  requestId: 'req-1',
};
const T0 = new Date('2026-12-01T08:00:00.000Z');

function commentRow(overrides: Record<string, unknown> = {}) {
  return {
    id: COMMENT,
    cardId: CARD,
    body: 'Looks good',
    createdAt: T0,
    updatedAt: T0,
    author: { id: ACTOR, name: 'Ann', avatarUrl: null },
    mentions: [],
    ...overrides,
  };
}

function setup(role: Role, authorId: string = ACTOR) {
  const order: string[] = [];
  const prisma = {
    comment: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    card: {
      findUnique: jest.fn().mockResolvedValue({
        id: CARD,
        title: 'Write tests',
        listId: LIST,
        createdById: OTHER,
        assignees: [{ userId: OTHER }],
      }),
    },
    board: { findUnique: jest.fn().mockResolvedValue({ id: BOARD, title: 'Sprint' }) },
    // Every id that is asked about is a member, unless a test says otherwise.
    workspaceMember: {
      count: jest.fn(async (args: { where: { userId: { in: string[] } } }) => {
        return args.where.userId.in.length;
      }),
    },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation(async (fn: (tx: typeof prisma) => unknown) => {
    order.push('tx:start');
    const result = await fn(prisma);
    order.push('tx:end');
    return result;
  });
  prisma.comment.delete.mockImplementation(async () => {
    order.push('delete');
  });
  const events = { emit: jest.fn((name: string) => order.push(`emit:${name}`)) };
  const access = new AccessService(prisma as unknown as PrismaService);
  jest.spyOn(access, 'forCard').mockResolvedValue({
    userId: ACTOR,
    workspaceId: WS,
    role,
    boardId: BOARD,
    cardId: CARD,
    listId: LIST,
    createdById: OTHER,
  });
  jest.spyOn(access, 'forComment').mockResolvedValue({
    userId: ACTOR,
    workspaceId: WS,
    role,
    boardId: BOARD,
    commentId: COMMENT,
    cardId: CARD,
    authorId,
  });
  const service = new CommentsService(
    prisma as unknown as PrismaService,
    access,
    events as unknown as DomainEvents,
  );
  return { service, prisma, events, order, access };
}

async function failure(promise: Promise<unknown>): Promise<AppError | null> {
  try {
    await promise;
    return null;
  } catch (error) {
    if (error instanceof AppError) {
      return error;
    }
    throw error;
  }
}

describe('CommentsService.list', () => {
  function rows(count: number) {
    return Array.from({ length: count }, (_, i) =>
      commentRow({
        id: `bbbbbbbb-bbbb-4bbb-8bbb-${String(i).padStart(12, '0')}`,
        createdAt: new Date(T0.getTime() - i * 1000),
      }),
    );
  }

  it('reads limit + 1 rows newest first and returns a nextCursor when more exist', async () => {
    const { service, prisma } = setup('MEMBER');
    prisma.comment.findMany.mockResolvedValue(rows(3));
    const page = await service.list(ACTOR, CARD, { limit: 2 });

    const args = prisma.comment.findMany.mock.calls[0]![0];
    expect(args.where).toEqual({ cardId: CARD });
    expect(args.orderBy).toEqual([{ createdAt: 'desc' }, { id: 'desc' }]);
    expect(args.take).toBe(3);
    expect(page.items).toHaveLength(2);
    const second = rows(3)[1]!;
    expect(page.nextCursor).toBe(encodeCursor(second.createdAt, second.id));
  });

  it('returns nextCursor null on the last page and applies the keyset filter', async () => {
    const { service, prisma } = setup('MEMBER');
    prisma.comment.findMany.mockResolvedValue(rows(2));
    const cursor = encodeCursor(T0, COMMENT);
    const page = await service.list(ACTOR, CARD, { limit: 5, cursor });

    expect(page.nextCursor).toBeNull();
    expect(prisma.comment.findMany.mock.calls[0]![0].where).toEqual({
      cardId: CARD,
      OR: [{ createdAt: { lt: T0 } }, { createdAt: T0, id: { lt: COMMENT } }],
    });
  });

  it('rejects a malformed cursor with 400 VALIDATION_ERROR', async () => {
    const { service } = setup('MEMBER');
    expect((await failure(service.list(ACTOR, CARD, { limit: 5, cursor: 'garbage' })))?.code).toBe(
      ErrorCode.VALIDATION_ERROR,
    );
  });

  it('answers 404 for non-members', async () => {
    const { service, prisma, access } = setup('MEMBER');
    jest.spyOn(access, 'forCard').mockRejectedValue(AppError.notFound());
    expect((await failure(service.list(ACTOR, CARD, { limit: 5 })))?.code).toBe(
      ErrorCode.NOT_FOUND,
    );
    expect(prisma.comment.findMany).not.toHaveBeenCalled();
  });
});

describe('CommentsService.create', () => {
  function arrange(role: Role) {
    const ctx = setup(role);
    ctx.prisma.comment.create.mockResolvedValue(commentRow());
    return ctx;
  }

  it.each<Role>(['OWNER', 'ADMIN', 'MEMBER'])(
    'lets %s comment as themselves and emits comment.created with the card snapshot',
    async (role) => {
      const { service, prisma, events, order } = arrange(role);
      const comment = await service.create(CTX, CARD, { body: 'Looks good' });

      expect(prisma.comment.create.mock.calls[0]![0].data).toEqual({
        cardId: CARD,
        authorId: ACTOR,
        body: 'Looks good',
        mentions: { create: [] },
      });
      expect(prisma.workspaceMember.count).not.toHaveBeenCalled();
      expect(events.emit).toHaveBeenCalledWith(
        'comment.created',
        expect.objectContaining({
          workspaceId: WS,
          boardId: BOARD,
          actorId: ACTOR,
          comment,
          card: {
            id: CARD,
            title: 'Write tests',
            listId: LIST,
            createdById: OTHER,
            assigneeIds: [OTHER],
          },
          board: { id: BOARD, title: 'Sprint' },
        }),
      );
      expect(order).toEqual(['tx:start', 'tx:end', 'emit:comment.created']);
    },
  );

  it('keeps a client-made id', async () => {
    const { service, prisma } = arrange('MEMBER');
    await service.create(CTX, CARD, { id: COMMENT, body: 'x' });
    expect(prisma.comment.create.mock.calls[0]![0].data).toMatchObject({ id: COMMENT });
  });

  it('does not emit when the client id already exists (P2002 -> 409 by the filter)', async () => {
    const { service, prisma, events } = arrange('MEMBER');
    const duplicate = Object.assign(new Error('unique'), {
      name: 'PrismaClientKnownRequestError',
      code: 'P2002',
    });
    prisma.comment.create.mockRejectedValue(duplicate);
    await expect(service.create(CTX, CARD, { id: COMMENT, body: 'x' })).rejects.toBe(duplicate);
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 404 when the card vanished and for non-members', async () => {
    const { service, prisma, access } = arrange('MEMBER');
    prisma.card.findUnique.mockResolvedValue(null);
    expect((await failure(service.create(CTX, CARD, { body: 'x' })))?.code).toBe(
      ErrorCode.NOT_FOUND,
    );
    jest.spyOn(access, 'forCard').mockRejectedValue(AppError.notFound());
    prisma.$transaction.mockClear();
    expect((await failure(service.create(CTX, CARD, { body: 'x' })))?.code).toBe(
      ErrorCode.NOT_FOUND,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('CommentsService mentions', () => {
  const mention = (id: string) => ({ user: { id, name: `User ${id[0]}`, avatarUrl: null } });

  it('stores each mentioned member once, whatever the case of the uuid', async () => {
    const upper = 'ABCDEF00-0000-4000-8000-000000000001';
    const { service, prisma } = setup('MEMBER');
    prisma.comment.create.mockResolvedValue(
      commentRow({ mentions: [mention(OTHER), mention(upper.toLowerCase())] }),
    );
    const comment = await service.create(CTX, CARD, {
      body: '@Bo @Cy hi',
      mentionedUserIds: [OTHER, upper, OTHER, upper.toLowerCase()],
    });

    expect(prisma.workspaceMember.count).toHaveBeenCalledWith({
      where: { workspaceId: WS, userId: { in: [OTHER, upper.toLowerCase()] } },
    });
    expect(prisma.comment.create.mock.calls[0]![0].data.mentions).toEqual({
      create: [{ userId: OTHER }, { userId: upper.toLowerCase() }],
    });
    expect(comment.mentions.map((user) => user.id)).toEqual([OTHER, upper.toLowerCase()]);
  });

  it('answers 422 TARGET_NOT_MEMBER and writes nothing when somebody is not a member', async () => {
    const { service, prisma, events } = setup('MEMBER');
    prisma.workspaceMember.count.mockResolvedValue(1);
    const error = await failure(
      service.create(CTX, CARD, { body: 'hi', mentionedUserIds: [OTHER, THIRD] }),
    );
    expect(error?.code).toBe(ErrorCode.TARGET_NOT_MEMBER);
    expect(error?.status).toBe(422);
    expect(prisma.comment.create).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('reports only newly mentioned people after an edit', async () => {
    const { service, prisma, events } = setup('MEMBER');
    prisma.comment.findUnique.mockResolvedValue(commentRow({ mentions: [mention(OTHER)] }));
    prisma.comment.update.mockResolvedValue(
      commentRow({ body: 'both', mentions: [mention(OTHER), mention(THIRD)] }),
    );
    await service.update(CTX, COMMENT, { body: 'both', mentionedUserIds: [OTHER, THIRD] });

    expect(prisma.comment.update.mock.calls[0]![0].data).toEqual({
      body: 'both',
      mentions: { deleteMany: {}, create: [{ userId: OTHER }, { userId: THIRD }] },
    });
    expect(events.emit).toHaveBeenCalledWith(
      'comment.updated',
      expect.objectContaining({
        addedMentionIds: [THIRD],
        card: expect.objectContaining({ id: CARD, assigneeIds: [OTHER] }),
        board: { id: BOARD, title: 'Sprint' },
      }),
    );
  });

  it('keeps the mentions when mentionedUserIds is missing', async () => {
    const { service, prisma, events } = setup('MEMBER');
    prisma.comment.findUnique.mockResolvedValue(commentRow({ mentions: [mention(OTHER)] }));
    prisma.comment.update.mockResolvedValue(
      commentRow({ body: 'Edited', mentions: [mention(OTHER)] }),
    );
    await service.update(CTX, COMMENT, { body: 'Edited' });

    expect(prisma.comment.update.mock.calls[0]![0].data).toEqual({ body: 'Edited' });
    expect(prisma.workspaceMember.count).not.toHaveBeenCalled();
    expect(events.emit).toHaveBeenCalledWith(
      'comment.updated',
      expect.objectContaining({ addedMentionIds: [] }),
    );
  });

  it('removes all mentions with an empty list, even if the body is the same', async () => {
    const { service, prisma, events } = setup('MEMBER');
    prisma.comment.findUnique.mockResolvedValue(commentRow({ mentions: [mention(OTHER)] }));
    prisma.comment.update.mockResolvedValue(commentRow());
    await service.update(CTX, COMMENT, { body: 'Looks good', mentionedUserIds: [] });

    expect(prisma.comment.update.mock.calls[0]![0].data.mentions).toEqual({
      deleteMany: {},
      create: [],
    });
    expect(events.emit).toHaveBeenCalledWith(
      'comment.updated',
      expect.objectContaining({ addedMentionIds: [] }),
    );
  });

  it('writes and emits nothing when body and mentions are unchanged', async () => {
    const { service, prisma, events } = setup('MEMBER');
    prisma.comment.findUnique.mockResolvedValue(commentRow({ mentions: [mention(OTHER)] }));
    await service.update(CTX, COMMENT, { body: 'Looks good', mentionedUserIds: [OTHER, OTHER] });
    expect(prisma.comment.update).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 422 on edit for a non-member and writes nothing', async () => {
    const { service, prisma, events } = setup('MEMBER');
    prisma.comment.findUnique.mockResolvedValue(commentRow());
    prisma.workspaceMember.count.mockResolvedValue(0);
    const error = await failure(
      service.update(CTX, COMMENT, { body: 'x', mentionedUserIds: [THIRD] }),
    );
    expect(error?.code).toBe(ErrorCode.TARGET_NOT_MEMBER);
    expect(prisma.comment.update).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });
});

describe('CommentsService.update', () => {
  it.each<Role>(['OWNER', 'ADMIN', 'MEMBER'])(
    'lets the author (%s) edit and emits comment.updated',
    async (role) => {
      const { service, prisma, events, order } = setup(role);
      prisma.comment.findUnique.mockResolvedValue(commentRow());
      prisma.comment.update.mockResolvedValue(
        commentRow({ body: 'Edited', updatedAt: new Date(T0.getTime() + 5000) }),
      );
      const comment = await service.update(CTX, COMMENT, { body: 'Edited' });

      expect(prisma.comment.update.mock.calls[0]![0].data).toEqual({ body: 'Edited' });
      expect(comment.body).toBe('Edited');
      expect(events.emit).toHaveBeenCalledWith(
        'comment.updated',
        expect.objectContaining({ boardId: BOARD, comment }),
      );
      expect(order).toEqual(['tx:start', 'tx:end', 'emit:comment.updated']);
    },
  );

  it.each<Role>(['OWNER', 'ADMIN', 'MEMBER'])(
    "forbids %s from editing somebody else's comment (403)",
    async (role) => {
      const { service, prisma, events } = setup(role, OTHER);
      expect((await failure(service.update(CTX, COMMENT, { body: 'x' })))?.code).toBe(
        ErrorCode.FORBIDDEN,
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(events.emit).not.toHaveBeenCalled();
    },
  );

  it('does not write or emit when the body is unchanged', async () => {
    const { service, prisma, events } = setup('MEMBER');
    prisma.comment.findUnique.mockResolvedValue(commentRow());
    await service.update(CTX, COMMENT, { body: 'Looks good' });
    expect(prisma.comment.update).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 404 for non-members and when the comment vanished', async () => {
    const { service, prisma, access } = setup('MEMBER');
    prisma.comment.findUnique.mockResolvedValue(null);
    expect((await failure(service.update(CTX, COMMENT, { body: 'x' })))?.code).toBe(
      ErrorCode.NOT_FOUND,
    );
    jest.spyOn(access, 'forComment').mockRejectedValue(AppError.notFound());
    prisma.$transaction.mockClear();
    expect((await failure(service.update(CTX, COMMENT, { body: 'x' })))?.code).toBe(
      ErrorCode.NOT_FOUND,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('CommentsService.remove', () => {
  it.each<Role>(['OWNER', 'ADMIN'])(
    'lets %s delete a comment of somebody else and emits comment.deleted',
    async (role) => {
      const { service, prisma, events, order } = setup(role, OTHER);
      await service.remove(CTX, COMMENT);
      expect(prisma.comment.delete).toHaveBeenCalledWith({ where: { id: COMMENT } });
      expect(events.emit).toHaveBeenCalledWith(
        'comment.deleted',
        expect.objectContaining({ boardId: BOARD, commentId: COMMENT, cardId: CARD }),
      );
      expect(order).toEqual(['delete', 'emit:comment.deleted']);
    },
  );

  it('lets a MEMBER delete their own comment', async () => {
    const { service, prisma, events } = setup('MEMBER', ACTOR);
    await service.remove(CTX, COMMENT);
    expect(prisma.comment.delete).toHaveBeenCalled();
    expect(events.emit).toHaveBeenCalledTimes(1);
  });

  it("forbids a MEMBER deleting somebody else's comment (403)", async () => {
    const { service, prisma, events } = setup('MEMBER', OTHER);
    expect((await failure(service.remove(CTX, COMMENT)))?.code).toBe(ErrorCode.FORBIDDEN);
    expect(prisma.comment.delete).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 404 for non-members', async () => {
    const { service, prisma, access } = setup('OWNER');
    jest.spyOn(access, 'forComment').mockRejectedValue(AppError.notFound());
    expect((await failure(service.remove(CTX, COMMENT)))?.code).toBe(ErrorCode.NOT_FOUND);
    expect(prisma.comment.delete).not.toHaveBeenCalled();
  });
});
