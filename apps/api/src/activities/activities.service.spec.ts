import { Logger } from '@nestjs/common';
import { ErrorCode } from '@taskflow/shared';
import type { AccessService } from '../access/access.service';
import { AppError } from '../common/errors/app-error';
import { decodeCursor, encodeCursor } from '../common/pagination/cursor';
import type { BaseDomainEvent } from '../events/domain-events';
import type { DomainEvents } from '../events/domain-events.service';
import type { PrismaService } from '../prisma/prisma.service';
import { ActivitiesService, nextFallback, violatedReference } from './activities.service';
import type { NewActivity } from './activity-data';

const USER = '10000000-0000-4000-8000-000000000001';
const ACTOR = '10000000-0000-4000-8000-000000000002';
const WORKSPACE = '20000000-0000-4000-8000-000000000001';
const BOARD = '30000000-0000-4000-8000-000000000001';
const CARD = '50000000-0000-4000-8000-000000000001';
const EVENT = '60000000-0000-4000-8000-000000000001';
const MUTATION = '70000000-0000-4000-8000-000000000001';
const A1 = 'a0000000-0000-4000-8000-000000000001';
const A2 = 'a0000000-0000-4000-8000-000000000002';
const A3 = 'a0000000-0000-4000-8000-000000000003';
const AT = '2026-12-14T08:30:00.000Z';

function event(): BaseDomainEvent {
  return {
    eventId: EVENT,
    actorId: ACTOR,
    clientMutationId: MUTATION,
    workspaceId: WORKSPACE,
    boardId: BOARD,
    occurredAt: AT,
  };
}

function row(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    type: 'CARD_RENAMED' as const,
    boardId: BOARD,
    cardId: CARD,
    data: { cardTitle: 'Login page', from: 'Login', to: 'Login page' },
    createdAt: new Date(AT),
    actor: { id: ACTOR, name: 'An', avatarUrl: null },
    ...overrides,
  };
}

const renamed: NewActivity = {
  type: 'CARD_RENAMED',
  cardId: CARD,
  data: { cardTitle: 'Login page', from: 'Login', to: 'Login page' },
};
const completed: NewActivity = {
  type: 'CARD_COMPLETED',
  cardId: CARD,
  data: { cardTitle: 'Login page' },
};

/**
 * Shaped like Prisma 7 + `@prisma/adapter-pg`: the violated FK is in
 * `meta.driverAdapterError.cause.constraint.index`. No `constraint` = the driver did not say.
 */
function prismaError(code: string, constraint?: string): Error {
  return Object.assign(new Error(`prisma ${code}`), {
    name: 'PrismaClientKnownRequestError',
    code,
    meta: constraint
      ? {
          modelName: 'Activity',
          driverAdapterError: {
            name: 'DriverAdapterError',
            cause: { kind: 'ForeignKeyConstraintViolation', constraint: { index: constraint } },
          },
        }
      : { modelName: 'Activity' },
  });
}

type InsertArgs = { data: Array<{ cardId: string | null; actorId: string | null }> };

function insertCalls(prisma: { activity: { createManyAndReturn: jest.Mock } }): InsertArgs[] {
  return prisma.activity.createManyAndReturn.mock.calls.map(
    (call: unknown[]) => call[0] as InsertArgs,
  );
}

function setup() {
  const prisma = {
    activity: { createManyAndReturn: jest.fn(), findMany: jest.fn() },
  };
  const access = {
    forBoard: jest.fn().mockResolvedValue({ role: 'MEMBER', boardId: BOARD }),
    forCard: jest.fn().mockResolvedValue({ role: 'MEMBER', boardId: BOARD, cardId: CARD }),
    assert: jest.fn(),
  };
  const events = { emit: jest.fn() };
  const service = new ActivitiesService(
    prisma as unknown as PrismaService,
    access as unknown as AccessService,
    events as unknown as DomainEvents,
  );
  return { prisma, access, events, service };
}

describe('ActivitiesService.record', () => {
  it('inserts the rows in one statement (createdAt = occurredAt) then emits activity.created per row', async () => {
    const { prisma, events, service } = setup();
    prisma.activity.createManyAndReturn.mockResolvedValue([
      row(A1),
      row(A2, { type: 'CARD_COMPLETED', data: { cardTitle: 'Login page' }, actor: null }),
    ]);

    const result = await service.record(event(), BOARD, [renamed, completed]);

    expect(prisma.activity.createManyAndReturn).toHaveBeenCalledTimes(1);
    const args = prisma.activity.createManyAndReturn.mock.calls[0]?.[0] as {
      data: Record<string, unknown>[];
    };
    expect(args.data).toEqual([
      {
        workspaceId: WORKSPACE,
        boardId: BOARD,
        cardId: CARD,
        actorId: ACTOR,
        type: 'CARD_RENAMED',
        data: renamed.data,
        createdAt: new Date(AT),
      },
      {
        workspaceId: WORKSPACE,
        boardId: BOARD,
        cardId: CARD,
        actorId: ACTOR,
        type: 'CARD_COMPLETED',
        data: completed.data,
        createdAt: new Date(AT),
      },
    ]);

    expect(result).toEqual([
      {
        id: A1,
        type: 'CARD_RENAMED',
        actor: { id: ACTOR, name: 'An', avatarUrl: null },
        boardId: BOARD,
        cardId: CARD,
        data: renamed.data,
        createdAt: AT,
      },
      {
        id: A2,
        type: 'CARD_COMPLETED',
        actor: null,
        boardId: BOARD,
        cardId: CARD,
        data: completed.data,
        createdAt: AT,
      },
    ]);

    expect(events.emit).toHaveBeenCalledTimes(2);
    const emitted = events.emit.mock.calls.map((call: unknown[]) => call[1]) as Array<{
      eventId: string;
    }>;
    expect(events.emit.mock.calls[0]?.[0]).toBe('activity.created');
    expect(emitted[0]).toEqual({
      eventId: expect.any(String) as string,
      actorId: ACTOR,
      clientMutationId: MUTATION,
      workspaceId: WORKSPACE,
      boardId: BOARD,
      occurredAt: AT,
      activity: result[0],
    });
    // Distinct ids: clients drop a seen eventId, two rows of one PATCH must both arrive.
    expect(new Set(emitted.map((payload) => payload.eventId)).size).toBe(2);
    expect(emitted.every((payload) => payload.eventId !== EVENT)).toBe(true);
  });

  it('does nothing for an empty list', async () => {
    const { prisma, events, service } = setup();
    await expect(service.record(event(), BOARD, [])).resolves.toEqual([]);
    expect(prisma.activity.createManyAndReturn).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('card deleted meanwhile (P2003 on card_id) -> retries with cardId null and keeps the row', async () => {
    const { prisma, events, service } = setup();
    prisma.activity.createManyAndReturn
      .mockRejectedValueOnce(prismaError('P2003', 'activities_card_id_fkey'))
      .mockResolvedValueOnce([row(A1, { cardId: null })]);

    const result = await service.record(event(), BOARD, [renamed]);

    const calls = insertCalls(prisma);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.data).toEqual([expect.objectContaining({ cardId: null, actorId: ACTOR })]);
    expect(result.map((activity) => activity.cardId)).toEqual([null]);
    expect(events.emit).toHaveBeenCalledTimes(1);
  });

  it('actor deleted meanwhile (P2003 on actor_id) -> retries with actorId null, keeps cardId and the row', async () => {
    const { prisma, events, service } = setup();
    prisma.activity.createManyAndReturn
      .mockRejectedValueOnce(prismaError('P2003', 'activities_actor_id_fkey'))
      .mockResolvedValueOnce([row(A1, { actor: null })]);

    const result = await service.record(event(), BOARD, [renamed, completed]);

    const calls = insertCalls(prisma);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.data).toEqual([
      expect.objectContaining({ cardId: CARD, actorId: null }),
      expect.objectContaining({ cardId: CARD, actorId: null }),
    ]);
    expect(result.map((activity) => activity.actor)).toEqual([null]);
    expect(events.emit).toHaveBeenCalledTimes(1);
  });

  it('actor deleted on a list/board activity (cardId null) -> retried with actorId null', async () => {
    const { prisma, service } = setup();
    prisma.activity.createManyAndReturn
      .mockRejectedValueOnce(prismaError('P2003', 'activities_actor_id_fkey'))
      .mockResolvedValueOnce([
        row(A1, { type: 'BOARD_RENAMED', cardId: null, data: { from: 'a', to: 'b' }, actor: null }),
      ]);

    const result = await service.record(event(), BOARD, [
      { type: 'BOARD_RENAMED', cardId: null, data: { from: 'a', to: 'b' } },
    ]);

    const calls = insertCalls(prisma);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.data).toEqual([expect.objectContaining({ cardId: null, actorId: null })]);
    expect(result).toHaveLength(1);
  });

  it('card and actor both deleted -> drops one reference per retry, then stores the row', async () => {
    const { prisma, events, service } = setup();
    prisma.activity.createManyAndReturn
      .mockRejectedValueOnce(prismaError('P2003', 'activities_card_id_fkey'))
      .mockRejectedValueOnce(prismaError('P2003', 'activities_actor_id_fkey'))
      .mockResolvedValueOnce([row(A1, { cardId: null, actor: null })]);

    await expect(service.record(event(), BOARD, [renamed])).resolves.toHaveLength(1);

    expect(insertCalls(prisma).map((call) => call.data[0])).toEqual([
      expect.objectContaining({ cardId: CARD, actorId: ACTOR }),
      expect.objectContaining({ cardId: null, actorId: ACTOR }),
      expect.objectContaining({ cardId: null, actorId: null }),
    ]);
    expect(events.emit).toHaveBeenCalledTimes(1);
  });

  it('board deleted meanwhile (P2003 on board_id) -> no retry, nothing stored or emitted, warn only', async () => {
    const { prisma, events, service } = setup();
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    prisma.activity.createManyAndReturn.mockRejectedValue(
      prismaError('P2003', 'activities_board_id_fkey'),
    );

    await expect(service.record(event(), BOARD, [renamed])).resolves.toEqual([]);

    expect(prisma.activity.createManyAndReturn).toHaveBeenCalledTimes(1);
    expect(events.emit).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(`eventId=${EVENT}`));
    warn.mockRestore();
  });

  it('unnamed P2003 every time -> drops the card, then the actor, then gives up (3 attempts)', async () => {
    const { prisma, events, service } = setup();
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    prisma.activity.createManyAndReturn.mockRejectedValue(prismaError('P2003'));

    await expect(service.record(event(), BOARD, [renamed])).resolves.toEqual([]);

    expect(insertCalls(prisma).map((call) => call.data[0])).toEqual([
      expect.objectContaining({ cardId: CARD, actorId: ACTOR }),
      expect.objectContaining({ cardId: null, actorId: ACTOR }),
      expect.objectContaining({ cardId: null, actorId: null }),
    ]);
    expect(events.emit).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('a system event (actorId null) on a list/board activity is not retried on P2003', async () => {
    const { prisma, service } = setup();
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    prisma.activity.createManyAndReturn.mockRejectedValue(prismaError('P2003'));

    await service.record({ ...event(), actorId: null }, BOARD, [
      { type: 'BOARD_RENAMED', cardId: null, data: { from: 'a', to: 'b' } },
    ]);

    expect(prisma.activity.createManyAndReturn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('rethrows any other error (the listener logs it)', async () => {
    const { prisma, events, service } = setup();
    prisma.activity.createManyAndReturn.mockRejectedValue(new Error('db down'));
    await expect(service.record(event(), BOARD, [renamed])).rejects.toThrow('db down');
    expect(events.emit).not.toHaveBeenCalled();
  });
});

describe('ActivitiesService reads', () => {
  it('board: checks board:read, newest first, take limit + 1, nextCursor from the last row', async () => {
    const { prisma, access, service } = setup();
    prisma.activity.findMany.mockResolvedValue([row(A3), row(A2), row(A1)]);

    const page = await service.listForBoard(USER, BOARD, { limit: 2 });

    expect(access.forBoard).toHaveBeenCalledWith(USER, BOARD);
    expect(access.assert).toHaveBeenCalledWith(expect.anything(), 'board:read');
    expect(prisma.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { boardId: BOARD },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 3,
      }),
    );
    expect(page.items.map((item) => item.id)).toEqual([A3, A2]);
    expect(page.nextCursor).not.toBeNull();
    expect(decodeCursor(page.nextCursor ?? '')).toEqual({ date: new Date(AT), id: A2 });
  });

  it('board: a cursor narrows to (createdAt, id) strictly older', async () => {
    const { prisma, service } = setup();
    prisma.activity.findMany.mockResolvedValue([row(A1)]);
    const cursor = encodeCursor(new Date(AT), A2);

    const page = await service.listForBoard(USER, BOARD, { limit: 20, cursor });

    expect(prisma.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          boardId: BOARD,
          OR: [{ createdAt: { lt: new Date(AT) } }, { createdAt: new Date(AT), id: { lt: A2 } }],
        },
      }),
    );
    expect(page.nextCursor).toBeNull();
  });

  it('board: non-member -> 404 from AccessService, no query', async () => {
    const { prisma, access, service } = setup();
    access.forBoard.mockRejectedValue(AppError.notFound());

    await expect(service.listForBoard(USER, BOARD, { limit: 20 })).rejects.toMatchObject({
      code: ErrorCode.NOT_FOUND,
    });
    expect(prisma.activity.findMany).not.toHaveBeenCalled();
  });

  it('board: an invalid cursor -> 400 VALIDATION_ERROR', async () => {
    const { service } = setup();
    await expect(
      service.listForBoard(USER, BOARD, { limit: 20, cursor: 'bm90LWEtY3Vyc29y' }),
    ).rejects.toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
  });

  it('card: checks access through the card, filters on cardId', async () => {
    const { prisma, access, service } = setup();
    prisma.activity.findMany.mockResolvedValue([]);

    const page = await service.listForCard(USER, CARD, { limit: 20 });

    expect(access.forCard).toHaveBeenCalledWith(USER, CARD);
    expect(access.assert).toHaveBeenCalledWith(expect.anything(), 'board:read');
    expect(prisma.activity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { cardId: CARD } }),
    );
    expect(page).toEqual({ items: [], nextCursor: null });
  });
});

describe('violatedReference', () => {
  const withMeta = (meta: unknown) =>
    Object.assign(new Error('fk'), { name: 'PrismaClientKnownRequestError', code: 'P2003', meta });

  it.each([
    ['activities_card_id_fkey', 'card'],
    ['activities_actor_id_fkey', 'actor'],
    ['activities_board_id_fkey', 'board'],
    ['activities_workspace_id_fkey', 'board'],
  ] as const)('adapter-pg constraint index %s -> %s', (index, expected) => {
    expect(violatedReference(prismaError('P2003', index))).toBe(expected);
  });

  it('adapter-pg constraint fields and the legacy field_name are understood too', () => {
    expect(
      violatedReference(
        withMeta({ driverAdapterError: { cause: { constraint: { fields: ['actor_id'] } } } }),
      ),
    ).toBe('actor');
    expect(violatedReference(withMeta({ field_name: 'activities_card_id_fkey (index)' }))).toBe(
      'card',
    );
  });

  it('missing or unexpected meta -> unknown', () => {
    expect(violatedReference(withMeta(undefined))).toBe('unknown');
    expect(violatedReference(withMeta({ driverAdapterError: 'x' }))).toBe('unknown');
    expect(violatedReference(withMeta({ field_name: 42 }))).toBe('unknown');
  });
});

describe('nextFallback', () => {
  const none = { card: false, actor: false };
  const both = { card: true, actor: true };

  it('drops exactly the named reference, and only once', () => {
    expect(nextFallback('card', none, both)).toEqual({ card: true, actor: false });
    expect(nextFallback('actor', none, both)).toEqual({ card: false, actor: true });
    expect(nextFallback('actor', { card: true, actor: false }, both)).toEqual(both);
    expect(nextFallback('actor', { card: false, actor: true }, both)).toBeNull();
  });

  it('board/workspace gone -> give up', () => {
    expect(nextFallback('board', none, both)).toBeNull();
  });

  it('unknown -> card first, then actor, then give up; never drops what is already null', () => {
    expect(nextFallback('unknown', none, both)).toEqual({ card: true, actor: false });
    expect(nextFallback('unknown', { card: true, actor: false }, both)).toEqual(both);
    expect(nextFallback('unknown', both, both)).toBeNull();
    expect(nextFallback('unknown', none, { card: false, actor: true })).toEqual({
      card: false,
      actor: true,
    });
    expect(nextFallback('unknown', none, none)).toBeNull();
    expect(nextFallback('card', none, { card: false, actor: true })).toBeNull();
  });
});
