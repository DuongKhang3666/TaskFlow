import { comparePositions, ErrorCode, type Role } from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import type { MutationContext } from '../common/decorators/mutation-context';
import { AppError } from '../common/errors/app-error';
import type { DomainEvents } from '../events/domain-events.service';
import type { PrismaService } from '../prisma/prisma.service';
import { CardsService } from './cards.service';

const WS = '22222222-2222-4222-8222-222222222222';
const BOARD = '33333333-3333-4333-8333-333333333333';
const LIST = '44444444-4444-4444-8444-444444444444';
const LIST_B = '88888888-8888-4888-8888-888888888888';
const CARD = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const CARD_X = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const CARD_Y = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const ACTOR = '11111111-1111-4111-8111-111111111111';
const OTHER = '55555555-5555-4555-8555-555555555555';
const CTX: MutationContext = {
  actorId: ACTOR,
  clientMutationId: '77777777-7777-4777-8777-777777777777',
  requestId: 'req-1',
};
const T0 = new Date('2026-12-01T08:00:00.000Z');

function cardRow(overrides: Record<string, unknown> = {}) {
  return {
    id: CARD,
    boardId: BOARD,
    listId: LIST,
    title: 'Write tests',
    description: null,
    position: 'a1',
    dueAt: null,
    completedAt: null,
    createdById: ACTOR,
    createdAt: T0,
    updatedAt: T0,
    assignees: [],
    labels: [],
    checklist: [],
    _count: { comments: 0, attachments: 0 },
    attachments: [],
    ...overrides,
  };
}

function setup(role: Role, createdById: string | null = ACTOR) {
  const order: string[] = [];
  const prisma = {
    card: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    list: { findUnique: jest.fn() },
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
  jest
    .spyOn(access, 'forList')
    .mockResolvedValue({ userId: ACTOR, workspaceId: WS, role, boardId: BOARD, listId: LIST });
  jest.spyOn(access, 'forCard').mockResolvedValue({
    userId: ACTOR,
    workspaceId: WS,
    role,
    boardId: BOARD,
    cardId: CARD,
    listId: LIST,
    createdById,
  });
  const service = new CardsService(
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

describe('CardsService.create', () => {
  it.each<Role>(['OWNER', 'ADMIN', 'MEMBER'])(
    'lets %s append a card, deriving board and creator from the list/JWT, and emits card.created',
    async (role) => {
      const { service, prisma, events, order } = setup(role);
      prisma.list.findUnique.mockResolvedValue({ id: LIST, title: 'To do' });
      prisma.card.findFirst.mockResolvedValue({ position: 'a3' });
      prisma.card.create.mockResolvedValue(cardRow({ position: 'a4' }));
      const card = await service.create(CTX, LIST, { title: 'Write tests' });

      const data = prisma.card.create.mock.calls[0]![0].data;
      expect(data).toMatchObject({
        boardId: BOARD,
        listId: LIST,
        title: 'Write tests',
        createdById: ACTOR,
      });
      expect(comparePositions(data.position, 'a3')).toBeGreaterThan(0);
      expect(data).not.toHaveProperty('id');
      expect(events.emit).toHaveBeenCalledWith(
        'card.created',
        expect.objectContaining({
          workspaceId: WS,
          boardId: BOARD,
          actorId: ACTOR,
          clientMutationId: CTX.clientMutationId,
          card,
          list: { id: LIST, title: 'To do' },
        }),
      );
      expect(order).toEqual(['tx:start', 'tx:end', 'emit:card.created']);
    },
  );

  it('uses the client id and the first key in an empty list', async () => {
    const { service, prisma } = setup('MEMBER');
    prisma.list.findUnique.mockResolvedValue({ id: LIST, title: 'To do' });
    prisma.card.findFirst.mockResolvedValue(null);
    prisma.card.create.mockResolvedValue(cardRow({ position: 'a0' }));
    await service.create(CTX, LIST, { id: CARD, title: 'x' });
    expect(prisma.card.create.mock.calls[0]![0].data).toMatchObject({ id: CARD, position: 'a0' });
  });

  it('does not emit when the client id already exists (P2002 -> 409 by the filter)', async () => {
    const { service, prisma, events } = setup('MEMBER');
    prisma.list.findUnique.mockResolvedValue({ id: LIST, title: 'To do' });
    prisma.card.findFirst.mockResolvedValue(null);
    const duplicate = Object.assign(new Error('unique'), {
      name: 'PrismaClientKnownRequestError',
      code: 'P2002',
    });
    prisma.card.create.mockRejectedValue(duplicate);
    await expect(service.create(CTX, LIST, { id: CARD, title: 'x' })).rejects.toBe(duplicate);
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 404 when the list vanished and for non-members (no write)', async () => {
    const { service, prisma, access } = setup('MEMBER');
    prisma.list.findUnique.mockResolvedValue(null);
    expect((await failure(service.create(CTX, LIST, { title: 'x' })))?.code).toBe(
      ErrorCode.NOT_FOUND,
    );
    jest.spyOn(access, 'forList').mockRejectedValue(AppError.notFound());
    prisma.$transaction.mockClear();
    expect((await failure(service.create(CTX, LIST, { title: 'x' })))?.code).toBe(
      ErrorCode.NOT_FOUND,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('CardsService.get', () => {
  it('returns the detail DTO with description and attachments for any member', async () => {
    const { service, prisma } = setup('MEMBER');
    prisma.card.findUnique.mockResolvedValue(
      cardRow({
        description: 'hello',
        attachments: [
          {
            id: 'att-1',
            cardId: CARD,
            fileName: 'a.png',
            mimeType: 'image/png',
            sizeBytes: 10,
            url: 'https://res.cloudinary.com/x/image/upload/v1/a.png',
            resourceType: 'image',
            createdAt: T0,
            uploadedBy: { id: OTHER, name: 'Zed', avatarUrl: null },
          },
          {
            id: 'att-2',
            cardId: CARD,
            fileName: 'a.pdf',
            mimeType: 'application/pdf',
            sizeBytes: 10,
            url: 'https://res.cloudinary.com/x/raw/upload/v1/a.pdf',
            resourceType: 'raw',
            createdAt: T0,
            uploadedBy: null,
          },
        ],
      }),
    );
    const card = await service.get(ACTOR, CARD);
    expect(card.description).toBe('hello');
    expect(card.hasDescription).toBe(true);
    expect(card.attachments[0]).toMatchObject({
      thumbnailUrl: 'https://res.cloudinary.com/x/image/upload/c_fill,w_320,h_180/v1/a.png',
      uploadedBy: { id: OTHER, name: 'Zed', avatarUrl: null },
    });
    expect(card.attachments[1]).toMatchObject({ thumbnailUrl: null, uploadedBy: null });
  });

  it('answers 404 for non-members', async () => {
    const { service, prisma, access } = setup('MEMBER');
    jest.spyOn(access, 'forCard').mockRejectedValue(AppError.notFound());
    expect((await failure(service.get(ACTOR, CARD)))?.code).toBe(ErrorCode.NOT_FOUND);
    expect(prisma.card.findUnique).not.toHaveBeenCalled();
  });
});

describe('CardsService.update', () => {
  it('reports only real changes, omits description when it did not change, emits after commit', async () => {
    const { service, prisma, events, order } = setup('MEMBER');
    prisma.card.findUnique.mockResolvedValue(cardRow());
    prisma.card.update.mockResolvedValue(cardRow({ title: 'Renamed' }));
    const card = await service.update(CTX, CARD, { title: 'Renamed' });
    expect(card.title).toBe('Renamed');
    expect(prisma.card.update.mock.calls[0]![0].data).toEqual({ title: 'Renamed' });
    const [, payload] = events.emit.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(payload).toMatchObject({
      workspaceId: WS,
      boardId: BOARD,
      changes: [{ field: 'title', from: 'Write tests', to: 'Renamed' }],
    });
    expect(payload).not.toHaveProperty('description');
    expect(order).toEqual(['tx:start', 'tx:end', 'emit:card.updated']);
  });

  it('includes the new description in the event when it changed (null when cleared)', async () => {
    const { service, prisma, events } = setup('MEMBER');
    prisma.card.findUnique.mockResolvedValue(cardRow({ description: 'old' }));
    prisma.card.update.mockResolvedValue(cardRow({ description: null }));
    await service.update(CTX, CARD, { description: null });
    expect(events.emit).toHaveBeenCalledWith(
      'card.updated',
      expect.objectContaining({
        description: null,
        changes: [{ field: 'description', from: 'old', to: null }],
      }),
    );
  });

  it('changing or clearing dueAt re-arms the reminder', async () => {
    const { service, prisma, events } = setup('MEMBER');
    prisma.card.findUnique.mockResolvedValue(cardRow({ dueAt: new Date('2026-12-20T00:00:00Z') }));
    prisma.card.update.mockResolvedValue(cardRow());
    await service.update(CTX, CARD, { dueAt: null });
    expect(prisma.card.update.mock.calls[0]![0].data).toEqual({
      dueAt: null,
      dueReminderSentAt: null,
    });
    expect(events.emit).toHaveBeenCalledWith(
      'card.updated',
      expect.objectContaining({
        changes: [{ field: 'dueAt', from: '2026-12-20T00:00:00.000Z', to: null }],
      }),
    );
  });

  it('treats the same instant in another offset as unchanged (no write, no event)', async () => {
    const { service, prisma, events } = setup('MEMBER');
    prisma.card.findUnique.mockResolvedValue(cardRow({ dueAt: new Date('2026-12-20T00:00:00Z') }));
    await service.update(CTX, CARD, { dueAt: '2026-12-20T07:00:00+07:00' });
    expect(prisma.card.update).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('completed=true sets completedAt once; completed=false clears it', async () => {
    const { service, prisma, events } = setup('MEMBER');
    prisma.card.findUnique.mockResolvedValue(cardRow());
    prisma.card.update.mockResolvedValue(cardRow({ completedAt: T0 }));
    await service.update(CTX, CARD, { completed: true });
    expect(prisma.card.update.mock.calls[0]![0].data.completedAt).toBeInstanceOf(Date);
    expect(events.emit).toHaveBeenLastCalledWith(
      'card.updated',
      expect.objectContaining({ changes: [{ field: 'completed', from: false, to: true }] }),
    );

    prisma.card.update.mockClear();
    prisma.card.findUnique.mockResolvedValue(cardRow({ completedAt: T0 }));
    await service.update(CTX, CARD, { completed: true });
    expect(prisma.card.update).not.toHaveBeenCalled();

    prisma.card.update.mockResolvedValue(cardRow());
    await service.update(CTX, CARD, { completed: false });
    expect(prisma.card.update.mock.calls[0]![0].data).toEqual({ completedAt: null });
  });

  it('is a no-op when nothing changes (returns the card, no write, no event)', async () => {
    const { service, prisma, events } = setup('MEMBER');
    prisma.card.findUnique.mockResolvedValue(cardRow({ description: 'same' }));
    const card = await service.update(CTX, CARD, { title: 'Write tests', description: 'same' });
    expect(card.id).toBe(CARD);
    expect(prisma.card.update).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 404 when the card vanished and for non-members', async () => {
    const { service, prisma, access, events } = setup('MEMBER');
    prisma.card.findUnique.mockResolvedValue(null);
    expect((await failure(service.update(CTX, CARD, { title: 'x' })))?.code).toBe(
      ErrorCode.NOT_FOUND,
    );
    jest.spyOn(access, 'forCard').mockRejectedValue(AppError.notFound());
    prisma.$transaction.mockClear();
    expect((await failure(service.update(CTX, CARD, { title: 'x' })))?.code).toBe(
      ErrorCode.NOT_FOUND,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });
});

describe('CardsService.move', () => {
  const targetList = { id: LIST_B, title: 'Doing', boardId: BOARD };

  function arrange(
    prisma: ReturnType<typeof setup>['prisma'],
    options: { siblings?: { id: string; position: string }[]; card?: Record<string, unknown> } = {},
  ) {
    prisma.card.findUnique.mockResolvedValue({
      ...cardRow(options.card),
      list: { id: LIST, title: 'To do' },
    });
    prisma.list.findUnique.mockResolvedValue(targetList);
    prisma.card.findMany.mockResolvedValue(
      options.siblings ?? [
        { id: CARD_X, position: 'a0' },
        { id: CARD_Y, position: 'a2' },
      ],
    );
    prisma.card.update.mockImplementation(
      async (args: { data: { listId: string; position: string } }) =>
        cardRow({ listId: args.data.listId, position: args.data.position }),
    );
  }

  it('computes the key between afterCardId and its next sibling and writes only the moved row', async () => {
    const { service, prisma, events, order } = setup('MEMBER');
    arrange(prisma);
    const card = await service.move(CTX, CARD, { listId: LIST_B, afterCardId: CARD_X });

    expect(prisma.card.findMany).toHaveBeenCalledWith({
      where: { listId: LIST_B, id: { not: CARD } },
      select: { id: true, position: true },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
    });
    expect(prisma.card.update).toHaveBeenCalledTimes(1);
    const args = prisma.card.update.mock.calls[0]![0];
    expect(args.where).toEqual({ id: CARD });
    expect(Object.keys(args.data).sort()).toEqual(['listId', 'position']);
    expect(comparePositions(card.position, 'a0')).toBeGreaterThan(0);
    expect(comparePositions(card.position, 'a2')).toBeLessThan(0);
    expect(card.listId).toBe(LIST_B);
    expect(events.emit).toHaveBeenCalledWith(
      'card.moved',
      expect.objectContaining({
        workspaceId: WS,
        boardId: BOARD,
        actorId: ACTOR,
        clientMutationId: CTX.clientMutationId,
        card,
        fromListId: LIST,
        fromList: { id: LIST, title: 'To do' },
        toList: { id: LIST_B, title: 'Doing' },
      }),
    );
    expect(order).toEqual(['tx:start', 'tx:end', 'emit:card.moved']);
  });

  it('drops the card at the top with afterCardId = null', async () => {
    const { service, prisma } = setup('MEMBER');
    arrange(prisma);
    const card = await service.move(CTX, CARD, { listId: LIST_B, afterCardId: null });
    expect(comparePositions(card.position, 'a0')).toBeLessThan(0);
  });

  it('appends after the last card', async () => {
    const { service, prisma } = setup('MEMBER');
    arrange(prisma);
    const card = await service.move(CTX, CARD, { listId: LIST_B, afterCardId: CARD_Y });
    expect(comparePositions(card.position, 'a2')).toBeGreaterThan(0);
  });

  it('works in an empty destination list', async () => {
    const { service, prisma } = setup('MEMBER');
    arrange(prisma, { siblings: [] });
    const card = await service.move(CTX, CARD, { listId: LIST_B, afterCardId: null });
    expect(card.position).toBe('a0');
  });

  it('reorders inside the same list ignoring the moved card itself', async () => {
    const { service, prisma, events } = setup('MEMBER');
    arrange(prisma, { card: { position: 'a1' } });
    prisma.list.findUnique.mockResolvedValue({ id: LIST, title: 'To do', boardId: BOARD });
    const card = await service.move(CTX, CARD, { listId: LIST, afterCardId: CARD_Y });
    expect(comparePositions(card.position, 'a2')).toBeGreaterThan(0);
    expect(events.emit).toHaveBeenCalledWith(
      'card.moved',
      expect.objectContaining({ fromListId: LIST, toList: { id: LIST, title: 'To do' } }),
    );
  });

  it('answers 409 POSITION_CONFLICT when afterCardId is not in the target list', async () => {
    const { service, prisma, events } = setup('MEMBER');
    arrange(prisma);
    const error = await failure(service.move(CTX, CARD, { listId: LIST_B, afterCardId: OTHER }));
    expect(error?.code).toBe(ErrorCode.POSITION_CONFLICT);
    expect(error?.status).toBe(409);
    expect(prisma.card.update).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 409 when afterCardId is the dragged card itself', async () => {
    const { service, prisma } = setup('MEMBER');
    arrange(prisma);
    expect(
      (await failure(service.move(CTX, CARD, { listId: LIST_B, afterCardId: CARD })))?.code,
    ).toBe(ErrorCode.POSITION_CONFLICT);
  });

  it.each([
    ['belongs to another board', { ...targetList, boardId: OTHER }],
    ['does not exist', null],
  ])(
    'answers 422 LIST_BOARD_MISMATCH when the target list %s (checked before positions)',
    async (_label, list) => {
      const { service, prisma, events } = setup('MEMBER');
      arrange(prisma);
      prisma.list.findUnique.mockResolvedValue(list);
      const error = await failure(service.move(CTX, CARD, { listId: LIST_B, afterCardId: OTHER }));
      expect(error?.code).toBe(ErrorCode.LIST_BOARD_MISMATCH);
      expect(error?.status).toBe(422);
      expect(prisma.card.findMany).not.toHaveBeenCalled();
      expect(prisma.card.update).not.toHaveBeenCalled();
      expect(events.emit).not.toHaveBeenCalled();
    },
  );

  it('emits nothing and writes nothing when list and key stay the same', async () => {
    const { service, prisma, events } = setup('MEMBER');
    arrange(prisma, { card: { position: 'a1' } });
    prisma.list.findUnique.mockResolvedValue({ id: LIST, title: 'To do', boardId: BOARD });
    // a1 already sits right after a0: the midpoint of (a0, a2) is a1 again.
    await service.move(CTX, CARD, { listId: LIST, afterCardId: CARD_X });
    expect(prisma.card.update).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('does not emit when the write fails (rollback)', async () => {
    const { service, prisma, events } = setup('MEMBER');
    arrange(prisma);
    prisma.card.update.mockRejectedValue(new Error('db down'));
    await expect(service.move(CTX, CARD, { listId: LIST_B, afterCardId: null })).rejects.toThrow(
      'db down',
    );
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('propagates 404 for non-members before anything else', async () => {
    const { service, prisma, access } = setup('MEMBER');
    jest.spyOn(access, 'forCard').mockRejectedValue(AppError.notFound());
    expect(
      (await failure(service.move(CTX, CARD, { listId: LIST_B, afterCardId: null })))?.code,
    ).toBe(ErrorCode.NOT_FOUND);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('answers 404 when the card vanished before the transaction read it', async () => {
    const { service, prisma } = setup('MEMBER');
    prisma.card.findUnique.mockResolvedValue(null);
    expect(
      (await failure(service.move(CTX, CARD, { listId: LIST_B, afterCardId: null })))?.code,
    ).toBe(ErrorCode.NOT_FOUND);
  });
});

describe('CardsService.remove', () => {
  function arrange(prisma: ReturnType<typeof setup>['prisma'], order: string[]) {
    prisma.card.findUnique.mockResolvedValue({ id: CARD, title: 'Write tests', listId: LIST });
    prisma.attachment.findMany.mockResolvedValue([{ publicId: 'p1', resourceType: 'image' }]);
    prisma.card.delete.mockImplementation(async () => {
      order.push('delete');
      return {};
    });
  }

  it.each<Role>(['OWNER', 'ADMIN'])('lets %s delete any card', async (role) => {
    const { service, prisma, events, order } = setup(role, OTHER);
    arrange(prisma, order);
    await service.remove(CTX, CARD);
    expect(events.emit).toHaveBeenCalledWith(
      'card.deleted',
      expect.objectContaining({
        workspaceId: WS,
        boardId: BOARD,
        card: { id: CARD, title: 'Write tests', listId: LIST },
        attachments: [{ publicId: 'p1', resourceType: 'image' }],
      }),
    );
    expect(order).toEqual(['tx:start', 'delete', 'tx:end', 'emit:card.deleted']);
  });

  it('lets a MEMBER delete the card they created', async () => {
    const { service, prisma, events, order } = setup('MEMBER', ACTOR);
    arrange(prisma, order);
    await service.remove(CTX, CARD);
    expect(events.emit).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['someone else created', OTHER],
    ['has no known creator', null],
  ])('forbids a MEMBER when %s the card (403)', async (_label, createdById) => {
    const { service, prisma, events } = setup('MEMBER', createdById);
    expect((await failure(service.remove(CTX, CARD)))?.code).toBe(ErrorCode.FORBIDDEN);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('does not emit when the delete fails, and answers 404 when already gone', async () => {
    const { service, prisma, events, order } = setup('OWNER');
    arrange(prisma, order);
    prisma.card.delete.mockRejectedValue(new Error('db down'));
    await expect(service.remove(CTX, CARD)).rejects.toThrow('db down');
    prisma.card.findUnique.mockResolvedValue(null);
    expect((await failure(service.remove(CTX, CARD)))?.code).toBe(ErrorCode.NOT_FOUND);
    expect(events.emit).not.toHaveBeenCalled();
  });
});
