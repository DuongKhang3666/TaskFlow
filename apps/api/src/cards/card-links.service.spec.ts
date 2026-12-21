import { ErrorCode, type Role } from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import type { MutationContext } from '../common/decorators/mutation-context';
import { AppError } from '../common/errors/app-error';
import type { DomainEvents } from '../events/domain-events.service';
import type { PrismaService } from '../prisma/prisma.service';
import { CardLinksService } from './card-links.service';

const WS = '22222222-2222-4222-8222-222222222222';
const BOARD = '33333333-3333-4333-8333-333333333333';
const LIST = '44444444-4444-4444-8444-444444444444';
const CARD = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const LABEL = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_BOARD = '99999999-9999-4999-8999-999999999999';
const ACTOR = '11111111-1111-4111-8111-111111111111';
const BOB = '55555555-5555-4555-8555-555555555555';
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
    ...overrides,
  };
}
const BOB_SUMMARY = { id: BOB, name: 'Bob', avatarUrl: null };
const BOARD_ROW = { id: BOARD, title: 'Sprint' };
const LABEL_ROW = { id: LABEL, boardId: BOARD, name: 'Bug', color: 'RED' };

function setup(role: Role) {
  const order: string[] = [];
  const prisma = {
    workspaceMember: { findUnique: jest.fn() },
    cardAssignee: { createMany: jest.fn(), deleteMany: jest.fn() },
    cardLabel: { createMany: jest.fn(), deleteMany: jest.fn() },
    card: { update: jest.fn() },
    board: { findUnique: jest.fn() },
    user: { findUnique: jest.fn() },
    label: { findUnique: jest.fn() },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation(async (fn: (tx: typeof prisma) => unknown) => {
    order.push('tx:start');
    const result = await fn(prisma);
    order.push('tx:end');
    return result;
  });
  prisma.card.update.mockResolvedValue(cardRow());
  prisma.board.findUnique.mockResolvedValue(BOARD_ROW);
  const events = { emit: jest.fn((name: string) => order.push(`emit:${name}`)) };
  const access = new AccessService(prisma as unknown as PrismaService);
  jest.spyOn(access, 'forCard').mockResolvedValue({
    userId: ACTOR,
    workspaceId: WS,
    role,
    boardId: BOARD,
    cardId: CARD,
    listId: LIST,
    createdById: ACTOR,
  });
  const service = new CardLinksService(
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

describe('CardLinksService.addAssignee', () => {
  it.each<Role>(['OWNER', 'ADMIN', 'MEMBER'])(
    'lets %s assign a workspace member and emits card.assignee_added after commit',
    async (role) => {
      const { service, prisma, events, order } = setup(role);
      prisma.workspaceMember.findUnique.mockResolvedValue({ user: BOB_SUMMARY });
      prisma.cardAssignee.createMany.mockResolvedValue({ count: 1 });
      prisma.card.update.mockResolvedValue(cardRow({ assignees: [{ userId: BOB }] }));
      await service.addAssignee(CTX, CARD, BOB);

      expect(prisma.workspaceMember.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { workspaceId_userId: { workspaceId: WS, userId: BOB } },
        }),
      );
      expect(prisma.cardAssignee.createMany.mock.calls[0]![0]).toMatchObject({
        data: [{ cardId: CARD, userId: BOB, assignedById: ACTOR }],
        skipDuplicates: true,
      });
      expect(events.emit).toHaveBeenCalledWith(
        'card.assignee_added',
        expect.objectContaining({
          workspaceId: WS,
          boardId: BOARD,
          actorId: ACTOR,
          assignee: BOB_SUMMARY,
          board: BOARD_ROW,
          card: expect.objectContaining({ id: CARD, assigneeIds: [BOB] }),
        }),
      );
      expect(order).toEqual(['tx:start', 'tx:end', 'emit:card.assignee_added']);
    },
  );

  it('rejects a user outside the workspace with 422 ASSIGNEE_NOT_MEMBER', async () => {
    const { service, prisma, events } = setup('MEMBER');
    prisma.workspaceMember.findUnique.mockResolvedValue(null);
    expect((await failure(service.addAssignee(CTX, CARD, BOB)))?.code).toBe(
      ErrorCode.ASSIGNEE_NOT_MEMBER,
    );
    expect(prisma.cardAssignee.createMany).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('is idempotent: an existing assignment answers without a second event', async () => {
    const { service, prisma, events } = setup('MEMBER');
    prisma.workspaceMember.findUnique.mockResolvedValue({ user: BOB_SUMMARY });
    prisma.cardAssignee.createMany.mockResolvedValue({ count: 0 });
    await service.addAssignee(CTX, CARD, BOB);
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 404 for non-members before touching the database', async () => {
    const { service, prisma, access } = setup('MEMBER');
    jest.spyOn(access, 'forCard').mockRejectedValue(AppError.notFound());
    expect((await failure(service.addAssignee(CTX, CARD, BOB)))?.code).toBe(ErrorCode.NOT_FOUND);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('CardLinksService.removeAssignee', () => {
  it('removes the assignment and emits card.assignee_removed', async () => {
    const { service, prisma, events, order } = setup('MEMBER');
    prisma.cardAssignee.deleteMany.mockResolvedValue({ count: 1 });
    prisma.user.findUnique.mockResolvedValue(BOB_SUMMARY);
    await service.removeAssignee(CTX, CARD, BOB);
    expect(prisma.cardAssignee.deleteMany).toHaveBeenCalledWith({
      where: { cardId: CARD, userId: BOB },
    });
    expect(events.emit).toHaveBeenCalledWith(
      'card.assignee_removed',
      expect.objectContaining({ assignee: BOB_SUMMARY, board: BOARD_ROW }),
    );
    expect(order).toEqual(['tx:start', 'tx:end', 'emit:card.assignee_removed']);
  });

  it('is idempotent: nothing to remove means no event', async () => {
    const { service, prisma, events } = setup('MEMBER');
    prisma.cardAssignee.deleteMany.mockResolvedValue({ count: 0 });
    await service.removeAssignee(CTX, CARD, BOB);
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 404 for non-members', async () => {
    const { service, prisma, access } = setup('MEMBER');
    jest.spyOn(access, 'forCard').mockRejectedValue(AppError.notFound());
    expect((await failure(service.removeAssignee(CTX, CARD, BOB)))?.code).toBe(ErrorCode.NOT_FOUND);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('CardLinksService.addLabel', () => {
  it.each<Role>(['OWNER', 'ADMIN', 'MEMBER'])(
    'lets %s attach a label of the same board and emits card.label_added',
    async (role) => {
      const { service, prisma, events, order } = setup(role);
      prisma.label.findUnique.mockResolvedValue(LABEL_ROW);
      prisma.cardLabel.createMany.mockResolvedValue({ count: 1 });
      prisma.card.update.mockResolvedValue(cardRow({ labels: [{ labelId: LABEL }] }));
      await service.addLabel(CTX, CARD, LABEL);
      expect(prisma.cardLabel.createMany.mock.calls[0]![0]).toMatchObject({
        data: [{ cardId: CARD, labelId: LABEL }],
        skipDuplicates: true,
      });
      expect(events.emit).toHaveBeenCalledWith(
        'card.label_added',
        expect.objectContaining({
          boardId: BOARD,
          label: LABEL_ROW,
          card: expect.objectContaining({ labelIds: [LABEL] }),
        }),
      );
      expect(order).toEqual(['tx:start', 'tx:end', 'emit:card.label_added']);
    },
  );

  it('rejects a label of another board with 422 LABEL_BOARD_MISMATCH', async () => {
    const { service, prisma, events } = setup('MEMBER');
    prisma.label.findUnique.mockResolvedValue({ ...LABEL_ROW, boardId: OTHER_BOARD });
    expect((await failure(service.addLabel(CTX, CARD, LABEL)))?.code).toBe(
      ErrorCode.LABEL_BOARD_MISMATCH,
    );
    expect(prisma.cardLabel.createMany).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers a missing label like a mismatch (no existence leak)', async () => {
    const { service, prisma } = setup('MEMBER');
    prisma.label.findUnique.mockResolvedValue(null);
    expect((await failure(service.addLabel(CTX, CARD, LABEL)))?.code).toBe(
      ErrorCode.LABEL_BOARD_MISMATCH,
    );
  });

  it('is idempotent: an existing link emits nothing', async () => {
    const { service, prisma, events } = setup('MEMBER');
    prisma.label.findUnique.mockResolvedValue(LABEL_ROW);
    prisma.cardLabel.createMany.mockResolvedValue({ count: 0 });
    await service.addLabel(CTX, CARD, LABEL);
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 404 for non-members', async () => {
    const { service, prisma, access } = setup('MEMBER');
    jest.spyOn(access, 'forCard').mockRejectedValue(AppError.notFound());
    expect((await failure(service.addLabel(CTX, CARD, LABEL)))?.code).toBe(ErrorCode.NOT_FOUND);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('CardLinksService.removeLabel', () => {
  it('detaches the label and emits card.label_removed', async () => {
    const { service, prisma, events, order } = setup('MEMBER');
    prisma.cardLabel.deleteMany.mockResolvedValue({ count: 1 });
    prisma.label.findUnique.mockResolvedValue(LABEL_ROW);
    await service.removeLabel(CTX, CARD, LABEL);
    expect(prisma.cardLabel.deleteMany).toHaveBeenCalledWith({
      where: { cardId: CARD, labelId: LABEL },
    });
    expect(events.emit).toHaveBeenCalledWith(
      'card.label_removed',
      expect.objectContaining({ label: LABEL_ROW }),
    );
    expect(order).toEqual(['tx:start', 'tx:end', 'emit:card.label_removed']);
  });

  it('is idempotent: nothing to detach means no event', async () => {
    const { service, prisma, events } = setup('MEMBER');
    prisma.cardLabel.deleteMany.mockResolvedValue({ count: 0 });
    await service.removeLabel(CTX, CARD, LABEL);
    expect(events.emit).not.toHaveBeenCalled();
  });
});

describe('CardLinksService updatedAt bump', () => {
  const T1 = new Date('2026-12-01T09:00:00.000Z');

  it.each([
    [
      'addAssignee',
      'cardAssignee',
      'createMany',
      (s: CardLinksService) => s.addAssignee(CTX, CARD, BOB),
    ],
    [
      'removeAssignee',
      'cardAssignee',
      'deleteMany',
      (s: CardLinksService) => s.removeAssignee(CTX, CARD, BOB),
    ],
    ['addLabel', 'cardLabel', 'createMany', (s: CardLinksService) => s.addLabel(CTX, CARD, LABEL)],
    [
      'removeLabel',
      'cardLabel',
      'deleteMany',
      (s: CardLinksService) => s.removeLabel(CTX, CARD, LABEL),
    ],
  ] as const)(
    '%s writes cards.updated_at and emits the new value',
    async (_name, table, method, run) => {
      const { service, prisma, events } = setup('MEMBER');
      prisma.workspaceMember.findUnique.mockResolvedValue({ user: BOB_SUMMARY });
      prisma[table][method].mockResolvedValue({ count: 1 });
      prisma.user.findUnique.mockResolvedValue(BOB_SUMMARY);
      prisma.label.findUnique.mockResolvedValue(LABEL_ROW);
      prisma.card.update.mockResolvedValue(cardRow({ updatedAt: T1 }));
      await run(service);

      const args = prisma.card.update.mock.calls[0]![0] as {
        where: { id: string };
        data: { updatedAt: Date };
      };
      expect(args.where).toEqual({ id: CARD });
      expect(args.data.updatedAt).toBeInstanceOf(Date);
      expect(events.emit).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          card: expect.objectContaining({ updatedAt: T1.toISOString() }),
        }),
      );
    },
  );

  it.each([
    [
      'addAssignee',
      'cardAssignee',
      'createMany',
      (s: CardLinksService) => s.addAssignee(CTX, CARD, BOB),
    ],
    [
      'removeAssignee',
      'cardAssignee',
      'deleteMany',
      (s: CardLinksService) => s.removeAssignee(CTX, CARD, BOB),
    ],
    ['addLabel', 'cardLabel', 'createMany', (s: CardLinksService) => s.addLabel(CTX, CARD, LABEL)],
    [
      'removeLabel',
      'cardLabel',
      'deleteMany',
      (s: CardLinksService) => s.removeLabel(CTX, CARD, LABEL),
    ],
  ] as const)(
    '%s on a no-op neither touches the card nor emits',
    async (_n, table, method, run) => {
      const { service, prisma, events } = setup('MEMBER');
      prisma.workspaceMember.findUnique.mockResolvedValue({ user: BOB_SUMMARY });
      prisma[table][method].mockResolvedValue({ count: 0 });
      prisma.label.findUnique.mockResolvedValue(LABEL_ROW);
      await run(service);
      expect(prisma.card.update).not.toHaveBeenCalled();
      expect(events.emit).not.toHaveBeenCalled();
    },
  );
});
