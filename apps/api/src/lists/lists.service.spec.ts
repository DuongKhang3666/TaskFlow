import { comparePositions, ErrorCode, type Role } from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import type { MutationContext } from '../common/decorators/mutation-context';
import { AppError } from '../common/errors/app-error';
import type { DomainEvents } from '../events/domain-events.service';
import type { PrismaService } from '../prisma/prisma.service';
import { ListsService } from './lists.service';

const WS = '22222222-2222-4222-8222-222222222222';
const BOARD = '33333333-3333-4333-8333-333333333333';
const LIST = '44444444-4444-4444-8444-444444444444';
const LIST_B = '88888888-8888-4888-8888-888888888888';
const LIST_C = '99999999-9999-4999-8999-999999999999';
const ACTOR = '11111111-1111-4111-8111-111111111111';
const CTX: MutationContext = {
  actorId: ACTOR,
  clientMutationId: '77777777-7777-4777-8777-777777777777',
  requestId: 'req-1',
};
const T0 = new Date('2026-12-01T08:00:00.000Z');

function listRow(overrides: Record<string, unknown> = {}) {
  return {
    id: LIST,
    boardId: BOARD,
    title: 'To do',
    color: 'BLUE',
    position: 'a1',
    createdAt: T0,
    updatedAt: T0,
    ...overrides,
  };
}

function setup(role: Role) {
  const order: string[] = [];
  const prisma = {
    list: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    card: { findMany: jest.fn() },
    attachment: { findMany: jest.fn() },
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
  jest.spyOn(access, 'forBoard').mockResolvedValue({
    userId: ACTOR,
    workspaceId: WS,
    role,
    boardId: BOARD,
    createdById: null,
  });
  jest
    .spyOn(access, 'forList')
    .mockResolvedValue({ userId: ACTOR, workspaceId: WS, role, boardId: BOARD, listId: LIST });
  const service = new ListsService(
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

describe('ListsService.create', () => {
  it.each<Role>(['OWNER', 'ADMIN', 'MEMBER'])(
    'lets %s append a list after the last one and emits list.created after commit',
    async (role) => {
      const { service, prisma, events, order } = setup(role);
      prisma.list.findFirst.mockResolvedValue({ position: 'a1', color: 'PURPLE' });
      prisma.list.create.mockResolvedValue(listRow({ position: 'a2', title: 'Doing' }));
      const list = await service.create(CTX, BOARD, { title: 'Doing' });

      expect(prisma.list.findFirst).toHaveBeenCalledWith({
        where: { boardId: BOARD },
        orderBy: [{ position: 'desc' }, { id: 'desc' }],
        select: { position: true, color: true },
      });
      const data = prisma.list.create.mock.calls[0]![0].data;
      expect(data.boardId).toBe(BOARD);
      // The next colour after the one of the last list.
      expect(data.color).toBe('ORANGE');
      expect(comparePositions(data.position, 'a1')).toBeGreaterThan(0);
      expect(data).not.toHaveProperty('id');
      expect(events.emit).toHaveBeenCalledWith(
        'list.created',
        expect.objectContaining({
          workspaceId: WS,
          boardId: BOARD,
          actorId: ACTOR,
          clientMutationId: CTX.clientMutationId,
          list,
        }),
      );
      expect(order).toEqual(['tx:start', 'tx:end', 'emit:list.created']);
    },
  );

  it('uses the first key on an empty board and the client id when given', async () => {
    const { service, prisma } = setup('MEMBER');
    prisma.list.findFirst.mockResolvedValue(null);
    prisma.list.create.mockResolvedValue(listRow({ position: 'a0' }));
    await service.create(CTX, BOARD, { id: LIST, title: 'First' });
    expect(prisma.list.create.mock.calls[0]![0].data).toEqual({
      id: LIST,
      boardId: BOARD,
      title: 'First',
      color: 'BLUE',
      position: 'a0',
    });
  });

  it.each([
    ['BLUE', 'PURPLE'],
    ['GREEN', 'BLUE'],
    ['GRAY', 'BLUE'],
  ])('gives a list appended after a %s one the color %s', async (previous, expected) => {
    const { service, prisma } = setup('MEMBER');
    prisma.list.findFirst.mockResolvedValue({ position: 'a1', color: previous });
    prisma.list.create.mockResolvedValue(listRow());
    await service.create(CTX, BOARD, { title: 'x' });
    expect(prisma.list.create.mock.calls[0]![0].data.color).toBe(expected);
  });

  it('keeps an explicit color', async () => {
    const { service, prisma } = setup('MEMBER');
    prisma.list.findFirst.mockResolvedValue({ position: 'a1', color: 'BLUE' });
    prisma.list.create.mockResolvedValue(listRow({ color: 'TEAL' }));
    const list = await service.create(CTX, BOARD, { title: 'x', color: 'TEAL' });
    expect(prisma.list.create.mock.calls[0]![0].data.color).toBe('TEAL');
    expect(list.color).toBe('TEAL');
  });

  it('does not emit when the client id already exists (P2002 is mapped to 409 by the filter)', async () => {
    const { service, prisma, events } = setup('MEMBER');
    prisma.list.findFirst.mockResolvedValue(null);
    const duplicate = Object.assign(new Error('unique'), {
      name: 'PrismaClientKnownRequestError',
      code: 'P2002',
    });
    prisma.list.create.mockRejectedValue(duplicate);
    await expect(service.create(CTX, BOARD, { id: LIST, title: 'x' })).rejects.toBe(duplicate);
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('propagates 404 for non-members without writing', async () => {
    const { service, prisma, access } = setup('MEMBER');
    jest.spyOn(access, 'forBoard').mockRejectedValue(AppError.notFound());
    expect((await failure(service.create(CTX, BOARD, { title: 'x' })))?.code).toBe(
      ErrorCode.NOT_FOUND,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('ListsService.update', () => {
  it('renames and emits list.updated with the real change', async () => {
    const { service, prisma, events, order } = setup('MEMBER');
    prisma.list.findUnique.mockResolvedValue(listRow());
    prisma.list.update.mockResolvedValue(listRow({ title: 'Backlog' }));
    const list = await service.update(CTX, LIST, { title: 'Backlog' });
    expect(list.title).toBe('Backlog');
    expect(events.emit).toHaveBeenCalledWith(
      'list.updated',
      expect.objectContaining({
        boardId: BOARD,
        list,
        changes: [{ field: 'title', from: 'To do', to: 'Backlog' }],
      }),
    );
    expect(order).toEqual(['tx:start', 'tx:end', 'emit:list.updated']);
  });

  it('recolors without touching the title and reports the color change', async () => {
    const { service, prisma, events } = setup('MEMBER');
    prisma.list.findUnique.mockResolvedValue(listRow());
    prisma.list.update.mockResolvedValue(listRow({ color: 'PINK' }));
    const list = await service.update(CTX, LIST, { color: 'PINK' });

    expect(prisma.list.update.mock.calls[0]![0].data).toEqual({ color: 'PINK' });
    expect(events.emit).toHaveBeenCalledWith(
      'list.updated',
      expect.objectContaining({
        list,
        changes: [{ field: 'color', from: 'BLUE', to: 'PINK' }],
      }),
    );
  });

  it.each([
    ['an empty body', {}],
    ['the same title and color', { title: 'To do', color: 'BLUE' as const }],
  ])('is a no-op (no write, no event) for %s', async (_label, input) => {
    const { service, prisma, events } = setup('MEMBER');
    prisma.list.findUnique.mockResolvedValue(listRow());
    await service.update(CTX, LIST, input);
    expect(prisma.list.update).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 404 when the list vanished', async () => {
    const { service, prisma } = setup('MEMBER');
    prisma.list.findUnique.mockResolvedValue(null);
    expect((await failure(service.update(CTX, LIST, { title: 'x' })))?.code).toBe(
      ErrorCode.NOT_FOUND,
    );
  });
});

describe('ListsService.move', () => {
  const siblings = [
    { id: LIST_B, position: 'a0' },
    { id: LIST_C, position: 'a2' },
  ];

  function arrange(prisma: ReturnType<typeof setup>['prisma']) {
    prisma.list.findUnique.mockResolvedValue(listRow({ position: 'a1' }));
    prisma.list.findMany.mockResolvedValue(siblings);
    prisma.list.update.mockImplementation(async (args: { data: { position: string } }) =>
      listRow({ position: args.data.position }),
    );
  }

  it('reads the siblings without the moved list and writes only the moved row', async () => {
    const { service, prisma, events, order } = setup('MEMBER');
    arrange(prisma);
    const list = await service.move(CTX, LIST, { afterListId: LIST_C });

    expect(prisma.list.findMany).toHaveBeenCalledWith({
      where: { boardId: BOARD, id: { not: LIST } },
      select: { id: true, position: true },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
    });
    expect(prisma.list.update).toHaveBeenCalledTimes(1);
    expect(prisma.list.update.mock.calls[0]![0].where).toEqual({ id: LIST });
    expect(comparePositions(list.position, 'a2')).toBeGreaterThan(0);
    expect(events.emit).toHaveBeenCalledWith(
      'list.moved',
      expect.objectContaining({ boardId: BOARD, workspaceId: WS, list }),
    );
    expect(order).toEqual(['tx:start', 'tx:end', 'emit:list.moved']);
  });

  it('moves to the head with afterListId = null', async () => {
    const { service, prisma } = setup('MEMBER');
    arrange(prisma);
    const list = await service.move(CTX, LIST, { afterListId: null });
    expect(comparePositions(list.position, 'a0')).toBeLessThan(0);
  });

  it('puts the list between two siblings', async () => {
    const { service, prisma } = setup('MEMBER');
    arrange(prisma);
    prisma.list.findUnique.mockResolvedValue(listRow({ position: 'a9' }));
    const list = await service.move(CTX, LIST, { afterListId: LIST_B });
    expect(comparePositions(list.position, 'a0')).toBeGreaterThan(0);
    expect(comparePositions(list.position, 'a2')).toBeLessThan(0);
  });

  it('answers 409 POSITION_CONFLICT when afterListId is not on the board', async () => {
    const { service, prisma, events } = setup('MEMBER');
    arrange(prisma);
    const error = await failure(service.move(CTX, LIST, { afterListId: ACTOR }));
    expect(error?.code).toBe(ErrorCode.POSITION_CONFLICT);
    expect(error?.status).toBe(409);
    expect(prisma.list.update).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 409 POSITION_CONFLICT when afterListId is the moved list itself', async () => {
    const { service, prisma } = setup('MEMBER');
    arrange(prisma);
    expect((await failure(service.move(CTX, LIST, { afterListId: LIST })))?.code).toBe(
      ErrorCode.POSITION_CONFLICT,
    );
  });

  it('emits nothing and writes nothing when the key would not change', async () => {
    const { service, prisma, events } = setup('MEMBER');
    arrange(prisma);
    // a1 already sits right after a0: the midpoint of (a0, a2) is a1 again.
    await service.move(CTX, LIST, { afterListId: LIST_B });
    expect(prisma.list.update).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('does not emit when the write fails', async () => {
    const { service, prisma, events } = setup('MEMBER');
    arrange(prisma);
    prisma.list.update.mockRejectedValue(new Error('db down'));
    await expect(service.move(CTX, LIST, { afterListId: null })).rejects.toThrow('db down');
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('propagates 404 for non-members', async () => {
    const { service, prisma, access } = setup('MEMBER');
    jest.spyOn(access, 'forList').mockRejectedValue(AppError.notFound());
    expect((await failure(service.move(CTX, LIST, { afterListId: null })))?.code).toBe(
      ErrorCode.NOT_FOUND,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('ListsService.remove', () => {
  it.each<Role>(['OWNER', 'ADMIN'])(
    'lets %s delete; the event has the card ids and file refs read before the delete',
    async (role) => {
      const { service, prisma, events, order } = setup(role);
      prisma.list.findUnique.mockResolvedValue({ id: LIST, title: 'To do' });
      prisma.card.findMany.mockResolvedValue([{ id: 'c1' }, { id: 'c2' }]);
      prisma.attachment.findMany.mockResolvedValue([{ publicId: 'p1', resourceType: 'raw' }]);
      prisma.list.delete.mockImplementation(async () => {
        order.push('delete');
        return {};
      });
      await service.remove(CTX, LIST);
      expect(prisma.attachment.findMany).toHaveBeenCalledWith({
        where: { card: { listId: LIST } },
        select: { publicId: true, resourceType: true },
      });
      expect(events.emit).toHaveBeenCalledWith(
        'list.deleted',
        expect.objectContaining({
          workspaceId: WS,
          boardId: BOARD,
          list: { id: LIST, title: 'To do' },
          cardIds: ['c1', 'c2'],
          attachments: [{ publicId: 'p1', resourceType: 'raw' }],
        }),
      );
      expect(order).toEqual(['tx:start', 'delete', 'tx:end', 'emit:list.deleted']);
    },
  );

  it('forbids a MEMBER (403)', async () => {
    const { service, prisma, events } = setup('MEMBER');
    expect((await failure(service.remove(CTX, LIST)))?.code).toBe(ErrorCode.FORBIDDEN);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 404 when the list is already gone', async () => {
    const { service, prisma, events } = setup('OWNER');
    prisma.list.findUnique.mockResolvedValue(null);
    expect((await failure(service.remove(CTX, LIST)))?.code).toBe(ErrorCode.NOT_FOUND);
    expect(events.emit).not.toHaveBeenCalled();
  });
});
