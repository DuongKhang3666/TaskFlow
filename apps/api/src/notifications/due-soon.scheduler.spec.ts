import { Logger } from '@nestjs/common';
import type { DomainEvents } from '../events/domain-events.service';
import type { AppConfig } from '../config/app-config';
import type { PrismaService } from '../prisma/prisma.service';
import {
  DUE_SOON_FIRST_RUN_DELAY_MS,
  DueSoonScheduler,
  toDueSoonEvent,
} from './due-soon.scheduler';

const WORKSPACE = '20000000-0000-4000-8000-000000000001';
const BOARD = '30000000-0000-4000-8000-000000000001';
const LIST = '40000000-0000-4000-8000-000000000001';
const CARD = '50000000-0000-4000-8000-000000000001';
const USER = '10000000-0000-4000-8000-000000000001';
const DUE = new Date('2026-12-13T08:30:00.000Z');

const claimedRow = {
  id: CARD,
  title: 'Login page',
  boardId: BOARD,
  listId: LIST,
  createdById: USER,
  dueAt: DUE,
  boardTitle: 'Sprint 12',
  workspaceId: WORKSPACE,
  assigneeIds: [USER],
};

function setup(
  env: {
    NODE_ENV?: 'development' | 'test' | 'production';
    DUE_SOON_CHECK_INTERVAL_MS?: number;
    DUE_SOON_WINDOW_HOURS?: number;
  } = {},
) {
  const prisma = { $queryRaw: jest.fn().mockResolvedValue([]) };
  const emitter = { emitAsync: jest.fn().mockResolvedValue([]) };
  const config = {
    env: {
      NODE_ENV: 'production',
      DUE_SOON_CHECK_INTERVAL_MS: 300_000,
      DUE_SOON_WINDOW_HOURS: 24,
      ...env,
    },
  };
  const scheduler = new DueSoonScheduler(
    prisma as unknown as PrismaService,
    emitter as unknown as DomainEvents,
    config as unknown as AppConfig,
  );
  return { prisma, emitter, scheduler };
}

/** `$queryRaw` is called as a tagged template: (strings, ...values). */
function sqlOf(prisma: { $queryRaw: jest.Mock }): { text: string; values: unknown[] } {
  const [strings, ...values] = prisma.$queryRaw.mock.calls[0] as [
    TemplateStringsArray,
    ...unknown[],
  ];
  return { text: strings.join('?').replace(/\s+/g, ' '), values };
}

describe('DueSoonScheduler.runOnce', () => {
  afterEach(() => jest.restoreAllMocks());

  it('claims rows atomically with one UPDATE ... RETURNING bounded by the window', async () => {
    const { prisma, scheduler } = setup({ DUE_SOON_WINDOW_HOURS: 12 });

    await expect(scheduler.runOnce()).resolves.toBe(0);

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    const { text, values } = sqlOf(prisma);
    expect(text).toContain('UPDATE cards SET due_reminder_sent_at = now()');
    expect(text).toContain('due_at BETWEEN now() AND now() + make_interval(hours => ?::int)');
    expect(text).toContain('completed_at IS NULL');
    expect(text).toContain('due_reminder_sent_at IS NULL');
    expect(text).toContain('RETURNING');
    expect(values).toEqual([12]);
  });

  it('emits one awaited card.due_soon per claimed card (actorId null)', async () => {
    const { prisma, emitter, scheduler } = setup();
    prisma.$queryRaw.mockResolvedValue([claimedRow, { ...claimedRow, id: LIST }]);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);

    await expect(scheduler.runOnce()).resolves.toBe(2);

    expect(emitter.emitAsync).toHaveBeenCalledTimes(2);
    expect(emitter.emitAsync).toHaveBeenCalledWith(
      'card.due_soon',
      expect.objectContaining({
        actorId: null,
        clientMutationId: null,
        workspaceId: WORKSPACE,
        boardId: BOARD,
        card: expect.objectContaining({ id: CARD, dueAt: DUE.toISOString() }),
        board: { id: BOARD, title: 'Sprint 12' },
      }),
    );
  });

  it('a second run with nothing left to claim emits nothing', async () => {
    const { prisma, emitter, scheduler } = setup();
    prisma.$queryRaw.mockResolvedValueOnce([claimedRow]).mockResolvedValueOnce([]);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);

    await scheduler.runOnce();
    await scheduler.runOnce();

    expect(emitter.emitAsync).toHaveBeenCalledTimes(1);
  });
});

describe('toDueSoonEvent', () => {
  it('maps a claimed row (dueAt as Date or string) to the event payload', () => {
    const event = toDueSoonEvent({ ...claimedRow, dueAt: DUE.toISOString() });

    expect(event).toMatchObject({
      actorId: null,
      workspaceId: WORKSPACE,
      boardId: BOARD,
      card: {
        id: CARD,
        title: 'Login page',
        listId: LIST,
        createdById: USER,
        assigneeIds: [USER],
        dueAt: DUE.toISOString(),
      },
      board: { id: BOARD, title: 'Sprint 12' },
    });
    expect(event.eventId).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('DueSoonScheduler interval', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('runs every DUE_SOON_CHECK_INTERVAL_MS and stops on shutdown', async () => {
    const { prisma, scheduler } = setup({ DUE_SOON_CHECK_INTERVAL_MS: 1_000 });

    scheduler.onApplicationBootstrap();
    expect(prisma.$queryRaw).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(1_000);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1_000);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);

    await scheduler.onModuleDestroy();
    await jest.advanceTimersByTimeAsync(5_000);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
  });

  it('skips a tick while the previous pass is still running', async () => {
    const { prisma, scheduler } = setup({ DUE_SOON_CHECK_INTERVAL_MS: 1_000 });
    let release: (rows: unknown[]) => void = () => undefined;
    prisma.$queryRaw.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));

    scheduler.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(3_000);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);

    release([]);
    await jest.advanceTimersByTimeAsync(1_000);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    await scheduler.onModuleDestroy();
  });

  it('a failing pass is logged and the next tick still runs', async () => {
    const { prisma, scheduler } = setup({ DUE_SOON_CHECK_INTERVAL_MS: 1_000 });
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    prisma.$queryRaw.mockRejectedValueOnce(new Error('db down'));

    scheduler.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(1_000);
    expect(error).toHaveBeenCalledWith('Due-soon check failed', expect.any(String));
    await jest.advanceTimersByTimeAsync(1_000);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);

    await scheduler.onModuleDestroy();
    error.mockRestore();
  });

  it('runs a first pass shortly after boot, without waiting for the first interval tick', async () => {
    const { prisma, scheduler } = setup({ DUE_SOON_CHECK_INTERVAL_MS: 300_000 });

    scheduler.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(DUE_SOON_FIRST_RUN_DELAY_MS - 1);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);

    // Only once: the next pass is the interval tick.
    await jest.advanceTimersByTimeAsync(300_000 - DUE_SOON_FIRST_RUN_DELAY_MS - 1);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    await scheduler.onModuleDestroy();
  });

  it('the boot pass is skipped while an interval pass is still running (no overlap)', async () => {
    const interval = DUE_SOON_FIRST_RUN_DELAY_MS - 1_000;
    const { prisma, scheduler } = setup({ DUE_SOON_CHECK_INTERVAL_MS: interval });
    let release: (rows: unknown[]) => void = () => undefined;
    prisma.$queryRaw.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));

    scheduler.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(interval);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    // Boot pass comes due while the first tick is still running.
    await jest.advanceTimersByTimeAsync(DUE_SOON_FIRST_RUN_DELAY_MS - interval);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);

    release([]);
    await jest.advanceTimersByTimeAsync(interval);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    await scheduler.onModuleDestroy();
  });

  it('an interval tick is skipped while the boot pass is still running (no overlap)', async () => {
    const interval = DUE_SOON_FIRST_RUN_DELAY_MS + 1_000;
    const { prisma, scheduler } = setup({ DUE_SOON_CHECK_INTERVAL_MS: interval });
    let release: (rows: unknown[]) => void = () => undefined;
    prisma.$queryRaw.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));

    scheduler.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(interval);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);

    release([]);
    await jest.advanceTimersByTimeAsync(interval);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    await scheduler.onModuleDestroy();
  });

  it('shutdown before the boot pass cancels it and waits for a running pass', async () => {
    const { prisma, scheduler } = setup({ DUE_SOON_CHECK_INTERVAL_MS: 300_000 });

    scheduler.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(DUE_SOON_FIRST_RUN_DELAY_MS - 1);
    await scheduler.onModuleDestroy();
    await jest.advanceTimersByTimeAsync(600_000);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('NODE_ENV=test: no boot pass (integration tests call runOnce themselves)', async () => {
    const { prisma, scheduler } = setup({ NODE_ENV: 'test', DUE_SOON_CHECK_INTERVAL_MS: 300_000 });

    scheduler.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(300_000 - 1);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    await scheduler.onModuleDestroy();
  });
});
