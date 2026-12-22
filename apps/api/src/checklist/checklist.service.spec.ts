import { comparePositions, ErrorCode, LIMITS, type Role } from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import type { MutationContext } from '../common/decorators/mutation-context';
import { AppError } from '../common/errors/app-error';
import type { DomainEvents } from '../events/domain-events.service';
import type { Prisma } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { ChecklistService } from './checklist.service';

const WS = '22222222-2222-4222-8222-222222222222';
const BOARD = '33333333-3333-4333-8333-333333333333';
const LIST = '44444444-4444-4444-8444-444444444444';
const CARD = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const ITEM_A = 'aaaaaaaa-0000-4000-8000-000000000001';
const ITEM_B = 'aaaaaaaa-0000-4000-8000-000000000002';
const ITEM_C = 'aaaaaaaa-0000-4000-8000-000000000003';
const ACTOR = '11111111-1111-4111-8111-111111111111';
const CTX: MutationContext = {
  actorId: ACTOR,
  clientMutationId: '77777777-7777-4777-8777-777777777777',
  requestId: 'req-1',
};
const T0 = new Date('2026-12-01T08:00:00.000Z');

function itemRow(overrides: Record<string, unknown> = {}) {
  return {
    id: ITEM_A,
    cardId: CARD,
    title: 'Write the spec',
    done: false,
    position: 'a0',
    createdAt: T0,
    updatedAt: T0,
    ...overrides,
  };
}

/** Three items in order A, B, C. */
function threeItems() {
  return [
    itemRow(),
    itemRow({ id: ITEM_B, title: 'Code', position: 'a1' }),
    itemRow({ id: ITEM_C, title: 'Ship', position: 'a2' }),
  ];
}

function setup(role: Role = 'MEMBER', itemId: string = ITEM_B) {
  const order: string[] = [];
  const prisma = {
    checklistItem: {
      findMany: jest.fn().mockImplementation(async () => {
        order.push('read');
        return threeItems();
      }),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    $queryRaw: jest.fn().mockImplementation(async () => {
      order.push('lock');
      return [{ id: CARD }];
    }),
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation(async (fn: (tx: typeof prisma) => unknown) => {
    order.push('tx:start');
    const result = await fn(prisma);
    order.push('tx:end');
    return result;
  });
  prisma.checklistItem.update.mockImplementation(
    async (args: { where: { id: string }; data: object }) => ({
      ...threeItems().find((item) => item.id === args.where.id),
      ...args.data,
    }),
  );
  const events = { emit: jest.fn((name: string) => order.push(`emit:${name}`)) };
  const access = new AccessService(prisma as unknown as PrismaService);
  jest.spyOn(access, 'forCard').mockResolvedValue({
    userId: ACTOR,
    workspaceId: WS,
    role,
    boardId: BOARD,
    cardId: CARD,
    listId: LIST,
    createdById: null,
  });
  jest.spyOn(access, 'forChecklistItem').mockResolvedValue({
    userId: ACTOR,
    workspaceId: WS,
    role,
    boardId: BOARD,
    itemId,
    cardId: CARD,
  });
  const service = new ChecklistService(
    prisma as unknown as PrismaService,
    access,
    events as unknown as DomainEvents,
  );
  const emittedItems = () =>
    (events.emit.mock.calls as unknown as [string, { items: { id: string }[] }][])[0]![1].items.map(
      (item) => item.id,
    );
  return { service, prisma, events, order, access, emittedItems };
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

describe('ChecklistService.create', () => {
  it.each<Role>(['OWNER', 'ADMIN', 'MEMBER'])(
    'lets %s append after the last item: lock, read, write, then emit the whole checklist',
    async (role) => {
      const { service, prisma, events, order, emittedItems } = setup(role);
      prisma.checklistItem.create.mockResolvedValue(
        itemRow({ id: LIST, title: 'Test', position: 'a3' }),
      );
      const item = await service.create(CTX, CARD, { title: 'Test' });

      const data = prisma.checklistItem.create.mock.calls[0]![0].data;
      expect(data).toMatchObject({ cardId: CARD, title: 'Test' });
      expect(data).not.toHaveProperty('id');
      expect(comparePositions(data.position, 'a2')).toBeGreaterThan(0);
      expect(item).toMatchObject({ title: 'Test', done: false, createdAt: T0.toISOString() });
      expect(events.emit).toHaveBeenCalledWith(
        'checklist.changed',
        expect.objectContaining({
          workspaceId: WS,
          boardId: BOARD,
          actorId: ACTOR,
          clientMutationId: CTX.clientMutationId,
          cardId: CARD,
        }),
      );
      expect(emittedItems()).toEqual([ITEM_A, ITEM_B, ITEM_C, LIST]);
      expect(order).toEqual(['tx:start', 'lock', 'read', 'tx:end', 'emit:checklist.changed']);
    },
  );

  it('locks the card row with a parameterised row lock', async () => {
    const { service, prisma } = setup();
    prisma.checklistItem.create.mockResolvedValue(itemRow());
    await service.create(CTX, CARD, { id: ITEM_A, title: 'x' });

    const [strings, ...values] = prisma.$queryRaw.mock.calls[0]! as [TemplateStringsArray, string];
    expect(strings.join('?')).toContain('FOR NO KEY UPDATE');
    expect(values).toEqual([CARD]);
    const data = prisma.checklistItem.create.mock.calls[0]![0]
      .data as Prisma.ChecklistItemUncheckedCreateInput;
    expect(data.id).toBe(ITEM_A);
  });

  it('allows the last free slot and answers 409 CHECKLIST_FULL at the limit', async () => {
    const { service, prisma, events } = setup();
    const rows = (count: number) =>
      Array.from({ length: count }, (_, i) =>
        itemRow({ id: `item-${i}`, position: `a${String(i).padStart(3, '0')}1` }),
      );
    prisma.checklistItem.findMany.mockResolvedValue(rows(LIMITS.checklistItems));
    const error = await failure(service.create(CTX, CARD, { title: 'one too many' }));
    expect(error?.code).toBe(ErrorCode.CHECKLIST_FULL);
    expect(error?.status).toBe(409);
    expect(prisma.checklistItem.create).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();

    prisma.checklistItem.findMany.mockResolvedValue(
      Array.from({ length: LIMITS.checklistItems - 1 }, (_, i) =>
        itemRow({ id: `item-${i}`, position: 'a0' }),
      ),
    );
    prisma.checklistItem.create.mockResolvedValue(itemRow());
    await service.create(CTX, CARD, { title: 'the last one' });
    expect(events.emit).toHaveBeenCalledTimes(1);
  });

  it('does not emit when the insert fails (P2002 is mapped to 409 by the filter)', async () => {
    const { service, prisma, events } = setup();
    const duplicate = Object.assign(new Error('unique'), {
      name: 'PrismaClientKnownRequestError',
      code: 'P2002',
    });
    prisma.checklistItem.create.mockRejectedValue(duplicate);
    await expect(service.create(CTX, CARD, { id: ITEM_A, title: 'x' })).rejects.toBe(duplicate);
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 404 for non-members and when the card vanished before the lock', async () => {
    const { service, prisma, access } = setup();
    prisma.$queryRaw.mockResolvedValue([]);
    expect((await failure(service.create(CTX, CARD, { title: 'x' })))?.code).toBe(
      ErrorCode.NOT_FOUND,
    );
    jest.spyOn(access, 'forCard').mockRejectedValue(AppError.notFound());
    prisma.$transaction.mockClear();
    expect((await failure(service.create(CTX, CARD, { title: 'x' })))?.code).toBe(
      ErrorCode.NOT_FOUND,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('ChecklistService.update', () => {
  it.each([
    ['title', { title: 'Code it' }],
    ['done', { done: true }],
    ['both', { title: 'Code it', done: true }],
  ])('writes the changed %s and emits the checklist in order', async (_label, input) => {
    const { service, prisma, order, emittedItems } = setup();
    const item = await service.update(CTX, ITEM_B, input);

    expect(prisma.checklistItem.update.mock.calls[0]![0]).toMatchObject({
      where: { id: ITEM_B },
      data: input,
    });
    expect(item).toMatchObject(input);
    expect(emittedItems()).toEqual([ITEM_A, ITEM_B, ITEM_C]);
    expect(order).toEqual(['tx:start', 'lock', 'read', 'tx:end', 'emit:checklist.changed']);
  });

  it.each([
    ['an empty body', {}],
    ['the same values', { title: 'Code', done: false }],
  ])('writes and emits nothing for %s', async (_label, input) => {
    const { service, prisma, events } = setup();
    const item = await service.update(CTX, ITEM_B, input);
    expect(item.title).toBe('Code');
    expect(prisma.checklistItem.update).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 404 for outsiders and when the item vanished before the lock', async () => {
    const { service, prisma, access, events } = setup('MEMBER', CARD);
    expect((await failure(service.update(CTX, CARD, { done: true })))?.code).toBe(
      ErrorCode.NOT_FOUND,
    );
    jest.spyOn(access, 'forChecklistItem').mockRejectedValue(AppError.notFound());
    prisma.$transaction.mockClear();
    expect((await failure(service.update(CTX, CARD, { done: true })))?.code).toBe(
      ErrorCode.NOT_FOUND,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });
});

describe('ChecklistService.move', () => {
  it.each([
    ['to the top', ITEM_C, null, [ITEM_C, ITEM_A, ITEM_B]],
    ['into the middle', ITEM_C, ITEM_A, [ITEM_A, ITEM_C, ITEM_B]],
    ['to the end', ITEM_A, ITEM_C, [ITEM_B, ITEM_C, ITEM_A]],
  ])('moves %s, writing only the moved row', async (_label, moved, afterItemId, expected) => {
    const { service, prisma, emittedItems } = setup('MEMBER', moved);
    await service.move(CTX, moved, { afterItemId });

    expect(prisma.checklistItem.update).toHaveBeenCalledTimes(1);
    expect(prisma.checklistItem.update.mock.calls[0]![0].where).toEqual({ id: moved });
    expect(emittedItems()).toEqual(expected);
  });

  it.each([
    ['the first item to the top', ITEM_A, null],
    ['an item after its current neighbour', ITEM_B, ITEM_A],
    ['the last item after its current neighbour', ITEM_C, ITEM_B],
  ])('is a no-op for %s', async (_label, moved, afterItemId) => {
    const { service, prisma, events } = setup('MEMBER', moved);
    await service.move(CTX, moved, { afterItemId });
    expect(prisma.checklistItem.update).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it.each([
    ['itself', ITEM_B],
    ['an item of another card', CARD],
  ])('answers 409 POSITION_CONFLICT when dropped after %s', async (_label, afterItemId) => {
    const { service, prisma, events } = setup();
    const error = await failure(service.move(CTX, ITEM_B, { afterItemId }));
    expect(error?.code).toBe(ErrorCode.POSITION_CONFLICT);
    expect(prisma.checklistItem.update).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });
});

describe('ChecklistService.remove', () => {
  it('deletes the item and emits the rest', async () => {
    const { service, prisma, order, emittedItems } = setup();
    await service.remove(CTX, ITEM_B);
    expect(prisma.checklistItem.delete).toHaveBeenCalledWith({ where: { id: ITEM_B } });
    expect(emittedItems()).toEqual([ITEM_A, ITEM_C]);
    expect(order).toEqual(['tx:start', 'lock', 'read', 'tx:end', 'emit:checklist.changed']);
  });

  it('answers 404 when the item is already gone and emits nothing', async () => {
    const { service, prisma, events } = setup('MEMBER', CARD);
    expect((await failure(service.remove(CTX, CARD)))?.code).toBe(ErrorCode.NOT_FOUND);
    expect(prisma.checklistItem.delete).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });
});
