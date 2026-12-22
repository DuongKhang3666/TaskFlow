import { ErrorCode, type Role } from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import type { BoardAccess } from '../access/access.types';
import type { BoardCache } from '../cache/board-cache';
import type { MutationContext } from '../common/decorators/mutation-context';
import { AppError } from '../common/errors/app-error';
import type { DomainEvents } from '../events/domain-events.service';
import type { PrismaService } from '../prisma/prisma.service';
import { BoardsService } from './boards.service';

const WS = '22222222-2222-4222-8222-222222222222';
const BOARD = '33333333-3333-4333-8333-333333333333';
const ACTOR = '11111111-1111-4111-8111-111111111111';
const OTHER = '55555555-5555-4555-8555-555555555555';
const CTX: MutationContext = {
  actorId: ACTOR,
  clientMutationId: '77777777-7777-4777-8777-777777777777',
  requestId: 'req-1',
};
const T0 = new Date('2026-12-01T08:00:00.000Z');

function boardRow(overrides: Record<string, unknown> = {}) {
  return {
    id: BOARD,
    workspaceId: WS,
    title: 'Roadmap',
    color: 'BLUE',
    createdById: ACTOR,
    createdAt: T0,
    updatedAt: T0,
    ...overrides,
  };
}

function setup(role: Role, createdById: string | null = ACTOR) {
  const order: string[] = [];
  const prisma = {
    board: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    attachment: { findMany: jest.fn() },
    workspaceMember: { findMany: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation(async (fn: (tx: typeof prisma) => unknown) => {
    order.push('tx:start');
    const result = await fn(prisma);
    order.push('tx:end');
    return result;
  });
  const events = { emit: jest.fn((name: string) => order.push(`emit:${name}`)) };
  const access = new AccessService(prisma as unknown as PrismaService);
  jest
    .spyOn(access, 'forWorkspace')
    .mockResolvedValue({ userId: ACTOR, workspaceId: WS, role, boardId: null });
  const boardAccess: BoardAccess = {
    userId: ACTOR,
    workspaceId: WS,
    role,
    boardId: BOARD,
    createdById,
  };
  jest.spyOn(access, 'forBoard').mockResolvedValue(boardAccess);
  const service = new BoardsService(
    prisma as unknown as PrismaService,
    access,
    events as unknown as DomainEvents,
    { getBoard: (_scope, load) => load() } as BoardCache,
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

describe('BoardsService.listByWorkspace', () => {
  it('lists boards newest first for any member', async () => {
    const { service, prisma } = setup('MEMBER');
    prisma.board.findMany.mockResolvedValue([boardRow()]);
    const boards = await service.listByWorkspace(ACTOR, WS);
    expect(boards).toEqual([
      {
        id: BOARD,
        workspaceId: WS,
        title: 'Roadmap',
        color: 'BLUE',
        createdById: ACTOR,
        createdAt: T0.toISOString(),
        updatedAt: T0.toISOString(),
      },
    ]);
    expect(prisma.board.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { workspaceId: WS },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
    );
  });

  it('propagates 404 for non-members before querying boards', async () => {
    const { service, prisma, access } = setup('MEMBER');
    jest.spyOn(access, 'forWorkspace').mockRejectedValue(AppError.notFound());
    expect((await failure(service.listByWorkspace(ACTOR, WS)))?.code).toBe(ErrorCode.NOT_FOUND);
    expect(prisma.board.findMany).not.toHaveBeenCalled();
  });
});

describe('BoardsService.create', () => {
  it.each<Role>(['OWNER', 'ADMIN', 'MEMBER'])(
    'lets %s create a board without lists and emits board.created after the write',
    async (role) => {
      const { service, prisma, events } = setup(role);
      prisma.board.create.mockResolvedValue(boardRow({ color: 'GREEN' }));
      const board = await service.create(CTX, WS, { title: 'Roadmap', color: 'GREEN' });
      expect(prisma.board.create).toHaveBeenCalledWith({
        data: { workspaceId: WS, title: 'Roadmap', color: 'GREEN', createdById: ACTOR },
        select: expect.any(Object),
      });
      expect(events.emit).toHaveBeenCalledWith(
        'board.created',
        expect.objectContaining({
          workspaceId: WS,
          boardId: BOARD,
          actorId: ACTOR,
          clientMutationId: CTX.clientMutationId,
          board,
        }),
      );
    },
  );

  it('leaves the color to the database default when it is omitted', async () => {
    const { service, prisma } = setup('MEMBER');
    prisma.board.create.mockResolvedValue(boardRow());
    await service.create(CTX, WS, { title: 'Roadmap' });
    expect(prisma.board.create.mock.calls[0]![0].data.color).toBeUndefined();
  });

  it('never emits when the insert fails', async () => {
    const { service, prisma, events } = setup('MEMBER');
    prisma.board.create.mockRejectedValue(new Error('db down'));
    await expect(service.create(CTX, WS, { title: 'x' })).rejects.toThrow('db down');
    expect(events.emit).not.toHaveBeenCalled();
  });
});

describe('BoardsService.update', () => {
  it('lets a MEMBER rename the board they created', async () => {
    const { service, prisma, events, order } = setup('MEMBER', ACTOR);
    prisma.board.findUnique.mockResolvedValue(boardRow());
    prisma.board.update.mockResolvedValue(boardRow({ title: 'New' }));
    const board = await service.update(CTX, BOARD, { title: 'New' });
    expect(board.title).toBe('New');
    expect(events.emit).toHaveBeenCalledWith(
      'board.updated',
      expect.objectContaining({
        boardId: BOARD,
        workspaceId: WS,
        board,
        changes: [{ field: 'title', from: 'Roadmap', to: 'New' }],
      }),
    );
    expect(order).toEqual(['tx:start', 'tx:end', 'emit:board.updated']);
  });

  it('forbids a MEMBER who is not the creator (403) and touches nothing', async () => {
    const { service, prisma, events } = setup('MEMBER', OTHER);
    expect((await failure(service.update(CTX, BOARD, { title: 'New' })))?.code).toBe(
      ErrorCode.FORBIDDEN,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('forbids a MEMBER when the creator is unknown (deleted user)', async () => {
    const { service } = setup('MEMBER', null);
    expect((await failure(service.update(CTX, BOARD, { title: 'New' })))?.code).toBe(
      ErrorCode.FORBIDDEN,
    );
  });

  it.each<Role>(['OWNER', 'ADMIN'])('lets %s rename a board they did not create', async (role) => {
    const { service, prisma, events } = setup(role, OTHER);
    prisma.board.findUnique.mockResolvedValue(boardRow());
    prisma.board.update.mockResolvedValue(boardRow({ color: 'RED' }));
    await service.update(CTX, BOARD, { color: 'RED' });
    expect(events.emit).toHaveBeenCalledWith(
      'board.updated',
      expect.objectContaining({ changes: [{ field: 'color', from: 'BLUE', to: 'RED' }] }),
    );
  });

  it('reports only the fields that really changed', async () => {
    const { service, prisma, events } = setup('OWNER');
    prisma.board.findUnique.mockResolvedValue(boardRow());
    prisma.board.update.mockResolvedValue(boardRow({ title: 'New' }));
    await service.update(CTX, BOARD, { title: 'New', color: 'BLUE' });
    expect(prisma.board.update.mock.calls[0]![0].data).toEqual({ title: 'New', color: 'BLUE' });
    expect(events.emit).toHaveBeenCalledWith(
      'board.updated',
      expect.objectContaining({ changes: [{ field: 'title', from: 'Roadmap', to: 'New' }] }),
    );
  });

  it('is a no-op without write and without event when nothing changes', async () => {
    const { service, prisma, events } = setup('OWNER');
    prisma.board.findUnique.mockResolvedValue(boardRow());
    const board = await service.update(CTX, BOARD, { title: 'Roadmap' });
    expect(board.title).toBe('Roadmap');
    expect(prisma.board.update).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 404 when the board vanished before the transaction read it', async () => {
    const { service, prisma, events } = setup('OWNER');
    prisma.board.findUnique.mockResolvedValue(null);
    expect((await failure(service.update(CTX, BOARD, { title: 'x' })))?.code).toBe(
      ErrorCode.NOT_FOUND,
    );
    expect(events.emit).not.toHaveBeenCalled();
  });
});

describe('BoardsService.remove', () => {
  it.each<Role>(['OWNER', 'ADMIN'])(
    'lets %s delete; the event carries the Cloudinary refs read before the delete',
    async (role) => {
      const { service, prisma, events, order } = setup(role);
      prisma.board.findUnique.mockResolvedValue({ id: BOARD, title: 'Roadmap' });
      prisma.attachment.findMany.mockResolvedValue([
        { publicId: 'p1', resourceType: 'image' },
        { publicId: 'p2', resourceType: 'weird' },
      ]);
      prisma.board.delete.mockImplementation(async () => {
        order.push('delete');
        return {};
      });
      await service.remove(CTX, BOARD);
      expect(prisma.attachment.findMany).toHaveBeenCalledWith({
        where: { card: { boardId: BOARD } },
        select: { publicId: true, resourceType: true },
      });
      expect(events.emit).toHaveBeenCalledWith(
        'board.deleted',
        expect.objectContaining({
          workspaceId: WS,
          boardId: BOARD,
          board: { id: BOARD, title: 'Roadmap' },
          attachments: [
            { publicId: 'p1', resourceType: 'image' },
            { publicId: 'p2', resourceType: 'raw' },
          ],
        }),
      );
      expect(order).toEqual(['tx:start', 'delete', 'tx:end', 'emit:board.deleted']);
    },
  );

  it('forbids a MEMBER even for their own board (403)', async () => {
    const { service, prisma, events } = setup('MEMBER', ACTOR);
    expect((await failure(service.remove(CTX, BOARD)))?.code).toBe(ErrorCode.FORBIDDEN);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('does not emit when the delete fails', async () => {
    const { service, prisma, events } = setup('OWNER');
    prisma.board.findUnique.mockResolvedValue({ id: BOARD, title: 'Roadmap' });
    prisma.attachment.findMany.mockResolvedValue([]);
    prisma.board.delete.mockRejectedValue(new Error('db down'));
    await expect(service.remove(CTX, BOARD)).rejects.toThrow('db down');
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 404 when the board is already gone', async () => {
    const { service, prisma } = setup('OWNER');
    prisma.board.findUnique.mockResolvedValue(null);
    expect((await failure(service.remove(CTX, BOARD)))?.code).toBe(ErrorCode.NOT_FOUND);
  });
});

describe('BoardsService.get', () => {
  const LIST_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const CARD_A = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

  function arrange(prisma: ReturnType<typeof setup>['prisma']) {
    prisma.board.findUnique.mockResolvedValue({
      ...boardRow(),
      lists: [
        {
          id: LIST_A,
          boardId: BOARD,
          title: 'To do',
          position: 'a0',
          createdAt: T0,
          updatedAt: T0,
        },
      ],
      labels: [{ id: 'l1', boardId: BOARD, name: 'bug', color: 'RED' }],
    });
    prisma.$queryRaw.mockResolvedValue([
      {
        id: CARD_A,
        boardId: BOARD,
        listId: LIST_A,
        title: 'Card',
        position: 'a0',
        dueAt: null,
        completedAt: null,
        createdById: ACTOR,
        createdAt: T0,
        updatedAt: T0,
        hasDescription: true,
        assigneeIds: null,
        labelIds: ['l1'],
        commentCount: 2,
        attachmentCount: 0,
        checklistTotal: 0,
        checklistDone: 0,
      },
    ]);
    prisma.workspaceMember.findMany.mockResolvedValue([
      { role: 'MEMBER', user: { id: OTHER, name: 'Zed', avatarUrl: null } },
      { role: 'OWNER', user: { id: ACTOR, name: 'Olive', avatarUrl: 'https://x/a.png' } },
      {
        role: 'MEMBER',
        user: { id: '66666666-6666-4666-8666-666666666666', name: 'abe', avatarUrl: null },
      },
    ]);
  }

  it('builds the DTO with a fixed number of calls (no N+1) and sorted members', async () => {
    const { service, prisma, access } = setup('MEMBER');
    arrange(prisma);
    const detail = await service.get(ACTOR, BOARD);

    expect(access.forBoard).toHaveBeenCalledTimes(1);
    expect(prisma.board.findUnique).toHaveBeenCalledTimes(1);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(prisma.workspaceMember.findMany).toHaveBeenCalledTimes(1);

    expect(detail.myRole).toBe('MEMBER');
    expect(detail.board.id).toBe(BOARD);
    expect(detail.lists.map((l) => l.id)).toEqual([LIST_A]);
    expect(detail.labels).toEqual([{ id: 'l1', boardId: BOARD, name: 'bug', color: 'RED' }]);
    expect(detail.cards).toEqual([
      expect.objectContaining({
        id: CARD_A,
        assigneeIds: [],
        labelIds: ['l1'],
        commentCount: 2,
        hasDescription: true,
        createdAt: T0.toISOString(),
      }),
    ]);
    expect(detail.members.map((m) => [m.name, m.role])).toEqual([
      ['Olive', 'OWNER'],
      ['abe', 'MEMBER'],
      ['Zed', 'MEMBER'],
    ]);
  });

  it('asks Prisma for lists ordered by (position, id)', async () => {
    const { service, prisma } = setup('MEMBER');
    arrange(prisma);
    await service.get(ACTOR, BOARD);
    const select = prisma.board.findUnique.mock.calls[0]![0].select;
    expect(select.lists.orderBy).toEqual([{ position: 'asc' }, { id: 'asc' }]);
  });

  it('does not read anything for a non-member (404 from AccessService)', async () => {
    const { service, prisma, access } = setup('MEMBER');
    jest.spyOn(access, 'forBoard').mockRejectedValue(AppError.notFound());
    expect((await failure(service.get(ACTOR, BOARD)))?.code).toBe(ErrorCode.NOT_FOUND);
    expect(prisma.board.findUnique).not.toHaveBeenCalled();
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('answers 404 when the board was deleted after the access check', async () => {
    const { service, prisma } = setup('MEMBER');
    arrange(prisma);
    prisma.board.findUnique.mockResolvedValue(null);
    expect((await failure(service.get(ACTOR, BOARD)))?.code).toBe(ErrorCode.NOT_FOUND);
  });
});
