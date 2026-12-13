import { ErrorCode } from '@taskflow/shared';
import { AppError } from '../common/errors/app-error';
import { decodeCursor, encodeCursor } from '../common/pagination/cursor';
import type { DomainEvents } from '../events/domain-events.service';
import type { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from './notifications.service';

const USER = '10000000-0000-4000-8000-000000000001';
const ACTOR = '10000000-0000-4000-8000-000000000002';
const WORKSPACE = '20000000-0000-4000-8000-000000000001';
const BOARD = '30000000-0000-4000-8000-000000000001';
const CARD = '50000000-0000-4000-8000-000000000001';
const N1 = 'a0000000-0000-4000-8000-000000000001';
const N2 = 'a0000000-0000-4000-8000-000000000002';
const N3 = 'a0000000-0000-4000-8000-000000000003';
const CREATED = new Date('2026-12-12T08:30:00.000Z');

function row(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    type: 'CARD_ASSIGNED' as const,
    workspaceId: WORKSPACE,
    boardId: BOARD,
    cardId: CARD,
    data: { cardTitle: 'Login page', boardTitle: 'Sprint 12' },
    readAt: null,
    createdAt: CREATED,
    actor: { id: ACTOR, name: 'An', avatarUrl: null },
    ...overrides,
  };
}

function setup() {
  const prisma = {
    notification: {
      createManyAndReturn: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      count: jest.fn(),
      updateMany: jest.fn(),
    },
    workspaceMember: { findMany: jest.fn() },
  };
  const events = { emit: jest.fn() };
  const service = new NotificationsService(
    prisma as unknown as PrismaService,
    events as unknown as DomainEvents,
  );
  return { prisma, events, service };
}

describe('NotificationsService.createMany', () => {
  it('inserts in one statement then emits notification.created per row', async () => {
    const { prisma, events, service } = setup();
    prisma.notification.createManyAndReturn.mockResolvedValue([
      { ...row(N1), userId: USER },
      { ...row(N2, { actor: null }), userId: ACTOR },
    ]);

    const result = await service.createMany({ clientMutationId: 'm1' }, [
      {
        userId: USER,
        type: 'CARD_ASSIGNED',
        actorId: ACTOR,
        workspaceId: WORKSPACE,
        boardId: BOARD,
        cardId: CARD,
        data: { cardTitle: 'Login page', boardTitle: 'Sprint 12' },
      },
      {
        userId: ACTOR,
        type: 'CARD_ASSIGNED',
        actorId: null,
        workspaceId: WORKSPACE,
        boardId: BOARD,
        cardId: CARD,
        data: { cardTitle: 'Login page', boardTitle: 'Sprint 12' },
      },
    ]);

    expect(prisma.notification.createManyAndReturn).toHaveBeenCalledTimes(1);
    expect(prisma.notification.createManyAndReturn.mock.calls[0][0].data).toHaveLength(2);
    expect(result.map((n) => n.id)).toEqual([N1, N2]);
    expect(events.emit).toHaveBeenCalledTimes(2);
    expect(events.emit).toHaveBeenNthCalledWith(
      1,
      'notification.created',
      expect.objectContaining({
        recipientId: USER,
        actorId: ACTOR,
        clientMutationId: 'm1',
        workspaceId: WORKSPACE,
        boardId: BOARD,
        occurredAt: CREATED.toISOString(),
        notification: expect.objectContaining({ id: N1, readAt: null }),
      }),
    );
    expect(events.emit).toHaveBeenNthCalledWith(
      2,
      'notification.created',
      expect.objectContaining({ recipientId: ACTOR, actorId: null }),
    );
    // Every emitted event has its own id.
    const [first, second] = events.emit.mock.calls.map(
      (call) => (call[1] as { eventId: string }).eventId,
    );
    expect(first).not.toEqual(second);
  });

  it('does nothing for an empty list', async () => {
    const { prisma, events, service } = setup();

    await expect(service.createMany({ clientMutationId: null }, [])).resolves.toEqual([]);

    expect(prisma.notification.createManyAndReturn).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('emits nothing when the insert fails', async () => {
    const { prisma, events, service } = setup();
    prisma.notification.createManyAndReturn.mockRejectedValue(new Error('FK violation'));

    await expect(
      service.createMany({ clientMutationId: null }, [
        {
          userId: USER,
          type: 'CARD_DUE_SOON',
          actorId: null,
          workspaceId: WORKSPACE,
          boardId: BOARD,
          cardId: CARD,
          data: { cardTitle: 'a', boardTitle: 'b', dueAt: CREATED.toISOString() },
        },
      ]),
    ).rejects.toThrow('FK violation');
    expect(events.emit).not.toHaveBeenCalled();
  });
});

describe('NotificationsService.currentMemberIds', () => {
  it('queries only the distinct candidates of the workspace', async () => {
    const { prisma, service } = setup();
    prisma.workspaceMember.findMany.mockResolvedValue([{ userId: USER }]);

    const ids = await service.currentMemberIds(WORKSPACE, [USER, ACTOR, USER]);

    expect([...ids]).toEqual([USER]);
    expect(prisma.workspaceMember.findMany).toHaveBeenCalledWith({
      where: { workspaceId: WORKSPACE, userId: { in: [USER, ACTOR] } },
      select: { userId: true },
    });
  });

  it('skips the query without candidates', async () => {
    const { prisma, service } = setup();

    expect((await service.currentMemberIds(WORKSPACE, [])).size).toBe(0);
    expect(prisma.workspaceMember.findMany).not.toHaveBeenCalled();
  });
});

describe('NotificationsService.list', () => {
  it('first page: recipient only, newest first, limit + 1 rows -> nextCursor', async () => {
    const { prisma, service } = setup();
    prisma.notification.findMany.mockResolvedValue([row(N3), row(N2), row(N1)]);

    const page = await service.list(USER, { limit: 2, unreadOnly: false });

    const args = prisma.notification.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ userId: USER });
    expect(args.orderBy).toEqual([{ createdAt: 'desc' }, { id: 'desc' }]);
    expect(args.take).toBe(3);
    expect(page.items.map((n) => n.id)).toEqual([N3, N2]);
    expect(page.nextCursor).not.toBeNull();
    expect(decodeCursor(page.nextCursor ?? '')).toEqual({ date: CREATED, id: N2 });
  });

  it('next page + unreadOnly: keyset on (createdAt, id) and readAt = null', async () => {
    const { prisma, service } = setup();
    prisma.notification.findMany.mockResolvedValue([row(N1)]);
    const cursor = encodeCursor(CREATED, N2);

    const page = await service.list(USER, { limit: 20, unreadOnly: true, cursor });

    expect(prisma.notification.findMany.mock.calls[0][0].where).toEqual({
      userId: USER,
      readAt: null,
      OR: [{ createdAt: { lt: CREATED } }, { createdAt: CREATED, id: { lt: N2 } }],
    });
    expect(page).toEqual({
      items: [expect.objectContaining({ id: N1, createdAt: CREATED.toISOString() })],
      nextCursor: null,
    });
  });

  it('rejects a forged cursor with 400 VALIDATION_ERROR', async () => {
    const { service } = setup();

    await expect(
      service.list(USER, { limit: 20, unreadOnly: false, cursor: 'garbage' }),
    ).rejects.toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
  });
});

describe('NotificationsService read state', () => {
  it('unreadCount counts unread rows of the recipient', async () => {
    const { prisma, service } = setup();
    prisma.notification.count.mockResolvedValue(3);

    await expect(service.unreadCount(USER)).resolves.toEqual({ count: 3 });
    expect(prisma.notification.count).toHaveBeenCalledWith({
      where: { userId: USER, readAt: null },
    });
  });

  it('markRead sets readAt only when unread and returns the DTO', async () => {
    const { prisma, service } = setup();
    const readAt = new Date('2026-12-12T09:00:00.000Z');
    prisma.notification.updateMany.mockResolvedValue({ count: 1 });
    prisma.notification.findFirst.mockResolvedValue(row(N1, { readAt }));

    const dto = await service.markRead(USER, N1);

    expect(prisma.notification.updateMany).toHaveBeenCalledWith({
      where: { id: N1, userId: USER, readAt: null },
      data: { readAt: expect.any(Date) },
    });
    expect(prisma.notification.findFirst.mock.calls[0][0].where).toEqual({ id: N1, userId: USER });
    expect(dto).toMatchObject({ id: N1, readAt: readAt.toISOString() });
  });

  it("markRead of someone else's (or a missing) notification -> 404", async () => {
    const { prisma, service } = setup();
    prisma.notification.updateMany.mockResolvedValue({ count: 0 });
    prisma.notification.findFirst.mockResolvedValue(null);

    const error = await service.markRead(USER, N1).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(ErrorCode.NOT_FOUND);
  });

  it('markAllRead returns the number of rows updated', async () => {
    const { prisma, service } = setup();
    prisma.notification.updateMany.mockResolvedValue({ count: 4 });

    await expect(service.markAllRead(USER)).resolves.toEqual({ updated: 4 });
    expect(prisma.notification.updateMany).toHaveBeenCalledWith({
      where: { userId: USER, readAt: null },
      data: { readAt: expect.any(Date) },
    });
  });
});
