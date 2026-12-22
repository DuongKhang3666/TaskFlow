import { Logger } from '@nestjs/common';
import type { AppConfig } from '../config/app-config';
import type { PrismaService } from '../prisma/prisma.service';
import type { RealtimeGateway } from './realtime.gateway';
import { RoomSweeper } from './room-sweeper';

const INTERVAL = 1_000;
const pair = (userId: string, workspaceId: string) => ({ userId, workspaceId });

function setup({ redisUrl = 'redis://unused' }: { redisUrl?: string | null } = {}) {
  const gateway = {
    localViewers: jest.fn(() => [pair('an', 'w1'), pair('binh', 'w1'), pair('an', 'w2')]),
    revokeMemberHere: jest.fn(),
    recountPresence: jest.fn(),
  };
  const findMany = jest.fn();
  findMany.mockResolvedValue([pair('an', 'w1'), pair('binh', 'w1'), pair('an', 'w2')]);
  const sweeper = new RoomSweeper(
    { workspaceMember: { findMany } } as unknown as PrismaService,
    gateway as unknown as RealtimeGateway,
    { env: { REDIS_URL: redisUrl ?? undefined } } as AppConfig,
    INTERVAL,
  );
  return { sweeper, gateway, findMany };
}

describe('RoomSweeper (ADR-30)', () => {
  const logs = { warn: jest.fn(), error: jest.fn() };
  beforeEach(() => {
    jest.useFakeTimers();
    logs.warn.mockReset();
    logs.error.mockReset();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(logs.warn);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(logs.error);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('revokes exactly the pairs that are no longer members, with one query', async () => {
    const { sweeper, gateway, findMany } = setup();
    // binh was removed from w1; an left w2 but is still in w1.
    findMany.mockResolvedValue([pair('an', 'w1')]);
    await sweeper.runOnce();

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findMany).toHaveBeenCalledWith({
      where: { workspaceId: { in: ['w1', 'w2'] }, userId: { in: ['an', 'binh'] } },
      select: { workspaceId: true, userId: true },
    });
    expect(gateway.revokeMemberHere.mock.calls).toEqual([
      [{ userId: 'binh', workspaceId: 'w1', boardIds: [] }],
      [{ userId: 'an', workspaceId: 'w2', boardIds: [] }],
    ]);
    expect(gateway.recountPresence).toHaveBeenCalledTimes(1);
  });

  it('revokes nobody when everyone is a member, and skips the query without viewers', async () => {
    const { sweeper, gateway, findMany } = setup();
    await sweeper.runOnce();
    expect(gateway.revokeMemberHere).not.toHaveBeenCalled();
    expect(logs.warn).not.toHaveBeenCalled();

    gateway.localViewers.mockReturnValue([]);
    await sweeper.runOnce();
    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it('a database failure revokes nobody, is logged without its message, presence still runs', async () => {
    const { sweeper, gateway, findMany } = setup();
    findMany.mockRejectedValue(new Error('query failed for user an@example.test'));
    await expect(sweeper.runOnce()).resolves.toBeUndefined();
    expect(gateway.revokeMemberHere).not.toHaveBeenCalled();
    expect(gateway.recountPresence).toHaveBeenCalledTimes(1);
    expect(logs.error.mock.calls).toEqual([['Room sweep failed error=Error']]);
  });

  it('runs every interval, never twice at the same time', async () => {
    const { sweeper, findMany } = setup();
    let finish: (rows: unknown[]) => void = () => undefined;
    findMany.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    sweeper.onApplicationBootstrap();

    await jest.advanceTimersByTimeAsync(INTERVAL * 3);
    expect(findMany).toHaveBeenCalledTimes(1);
    finish([]);
    await jest.advanceTimersByTimeAsync(INTERVAL);
    expect(findMany).toHaveBeenCalledTimes(2);
    sweeper.onModuleDestroy();
  });

  it('shutdown clears the timer and a sweep still running does nothing more', async () => {
    const { sweeper, gateway, findMany } = setup();
    let fail: (error: Error) => void = () => undefined;
    findMany.mockImplementationOnce(() => new Promise((_resolve, reject) => (fail = reject)));
    sweeper.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(INTERVAL);

    sweeper.onModuleDestroy();
    expect(jest.getTimerCount()).toBe(0);
    fail(new Error('client closed'));
    await jest.advanceTimersByTimeAsync(INTERVAL * 2);
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(gateway.recountPresence).not.toHaveBeenCalled();
    expect(logs.error).not.toHaveBeenCalled();
  });

  it('does not start without REDIS_URL', () => {
    const { sweeper } = setup({ redisUrl: null });
    sweeper.onApplicationBootstrap();
    expect(jest.getTimerCount()).toBe(0);
  });
});
