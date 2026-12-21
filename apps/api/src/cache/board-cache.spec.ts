import { Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { Redis } from 'ioredis';
import type { AppConfig } from '../config/app-config';
import { DOMAIN_EVENTS } from '../events/domain-events';
import { BOARD_CACHE, BoardCache } from './board-cache';

type Reply = [Error | null, unknown];

/** The few Redis commands the cache uses, over a Map; `down` makes every command fail. */
class FakeRedis {
  readonly data = new Map<string, string>();
  readonly ttl = new Map<string, number>();
  down = false;
  /** When set, `exec` waits for it: a slow server. */
  gate: Promise<void> | null = null;
  readonly disconnect = jest.fn();

  get(key: string): Promise<string | null> {
    return this.down ? Promise.reject(this.error()) : Promise.resolve(this.data.get(key) ?? null);
  }

  set(key: string, value: string | number, _ex: 'EX', seconds: number, nx?: 'NX'): Promise<'OK'> {
    if (this.down) {
      return Promise.reject(this.error());
    }
    if (nx === undefined || !this.data.has(key)) {
      this.data.set(key, String(value));
      this.ttl.set(key, seconds);
    }
    return Promise.resolve('OK');
  }

  pipeline() {
    const commands: Array<() => unknown> = [];
    const builder = {
      set: (key: string, value: number, ex: 'EX', seconds: number, nx: 'NX') => {
        commands.push(() => void this.set(key, value, ex, seconds, nx));
      },
      incr: (key: string) => {
        commands.push(() => {
          const next = Number(this.data.get(key) ?? 0) + 1;
          this.data.set(key, String(next));
          return next;
        });
      },
      expire: (key: string, seconds: number) => {
        commands.push(() => this.ttl.set(key, seconds) && 1);
      },
      mget: (keys: string[]) => {
        commands.push(() => keys.map((key) => this.data.get(key) ?? null));
      },
      exec: async (): Promise<Reply[]> => {
        await this.gate;
        return commands.map((run): Reply => (this.down ? [this.error(), null] : [null, run()]));
      },
    };
    return builder;
  }

  private error(): Error {
    return Object.assign(new Error('connect refused'), { code: 'ECONNREFUSED' });
  }
}

const SCOPE = { boardId: 'b1', workspaceId: 'w1' };
const OTHER_BOARD = { boardId: 'b2', workspaceId: 'w1' };

function setup(redis: FakeRedis | null = new FakeRedis(), version = '1.0.0') {
  const emitter = new EventEmitter2();
  const cache = new BoardCache(redis as unknown as Redis | null, emitter, {
    version,
  } as AppConfig);
  cache.onModuleInit();
  let title = 'v1';
  const load = jest.fn(() => Promise.resolve({ title }));
  return {
    redis: redis as FakeRedis,
    emitter,
    cache,
    load,
    change: (next: string) => {
      title = next;
    },
    emitBoardEvent: (name: string = DOMAIN_EVENTS.CARD_MOVED, boardId: string | null = 'b1') =>
      emitter.emit(name, { boardId, workspaceId: 'w1' }),
  };
}

describe('BoardCache (ADR-31)', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    warn.mockRestore();
    jest.useRealTimers();
  });

  it('serves the second read from Redis, with the TTL set', async () => {
    const { cache, load, redis } = setup();
    await expect(cache.getBoard(SCOPE, load)).resolves.toEqual({ title: 'v1' });
    await expect(cache.getBoard(SCOPE, load)).resolves.toEqual({ title: 'v1' });
    expect(load).toHaveBeenCalledTimes(1);
    const entry = [...redis.ttl].find(([key]) => key.startsWith('taskflow:1.0.0:board:b1:'));
    expect(entry?.[1]).toBe(BOARD_CACHE.ttlSeconds);
  });

  it('a board event retires the entry of that board only', async () => {
    const { cache, load, change, emitBoardEvent } = setup();
    const loadOther = jest.fn(() => Promise.resolve({ title: 'other' }));
    await cache.getBoard(SCOPE, load);
    await cache.getBoard(OTHER_BOARD, loadOther);

    change('v2');
    emitBoardEvent();
    await cache.settled();

    await expect(cache.getBoard(SCOPE, load)).resolves.toEqual({ title: 'v2' });
    await cache.getBoard(OTHER_BOARD, loadOther);
    expect(loadOther).toHaveBeenCalledTimes(1);
  });

  it.each([
    DOMAIN_EVENTS.WORKSPACE_MEMBER_ADDED,
    DOMAIN_EVENTS.WORKSPACE_MEMBER_ROLE_CHANGED,
    DOMAIN_EVENTS.WORKSPACE_MEMBER_REMOVED,
    DOMAIN_EVENTS.WORKSPACE_OWNERSHIP_TRANSFERRED,
  ])('%s retires every board of the workspace', async (name) => {
    const { cache, load, emitBoardEvent } = setup();
    await cache.getBoard(SCOPE, load);
    await cache.getBoard(OTHER_BOARD, load);
    emitBoardEvent(name, null);
    await cache.settled();
    await cache.getBoard(SCOPE, load);
    await cache.getBoard(OTHER_BOARD, load);
    expect(load).toHaveBeenCalledTimes(4);
  });

  it('listens to every event that can change a board and to no derived one', () => {
    const { emitter } = setup();
    const silent = Object.values(DOMAIN_EVENTS).filter((name) => emitter.listenerCount(name) === 0);
    expect(silent.sort()).toEqual(['activity.created', 'card.due_soon', 'notification.created']);
  });

  it('checklist.changed retires the board: it changes the card counters', async () => {
    const { cache, load, change, emitBoardEvent } = setup();
    await cache.getBoard(SCOPE, load);
    change('v2');
    emitBoardEvent(DOMAIN_EVENTS.CHECKLIST_CHANGED);
    await cache.settled();
    await expect(cache.getBoard(SCOPE, load)).resolves.toEqual({ title: 'v2' });
  });

  it('a workspace-level event without board id does not touch any version', async () => {
    const { cache, load, emitBoardEvent } = setup();
    await cache.getBoard(SCOPE, load);
    emitBoardEvent(DOMAIN_EVENTS.WORKSPACE_UPDATED, null);
    await cache.settled();
    await cache.getBoard(SCOPE, load);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('a slow reader cannot store old data under the new version', async () => {
    const { cache, load, change, emitBoardEvent } = setup();
    // The query returned the old rows, then a change commits before the reader stores them.
    const slowLoad = async () => {
      const old = await load();
      change('v2');
      emitBoardEvent();
      await cache.settled();
      return old;
    };
    await expect(cache.getBoard(SCOPE, slowLoad)).resolves.toEqual({ title: 'v1' });
    await expect(cache.getBoard(SCOPE, load)).resolves.toEqual({ title: 'v2' });
  });

  it('settled() waits for the increment that emit() started synchronously', async () => {
    const { cache, redis, emitBoardEvent } = setup();
    let release: () => void = () => undefined;
    redis.gate = new Promise((resolve) => (release = resolve));

    emitBoardEvent();
    let done = false;
    const settled = cache.settled().then(() => (done = true));
    await new Promise((resolve) => setImmediate(resolve));
    expect(done).toBe(false);
    release();
    await settled;
    expect(done).toBe(true);
  });

  it('versions lost by a flush never come back to a value that was used', async () => {
    const { cache, load, redis, emitBoardEvent } = setup();
    await cache.getBoard(SCOPE, load);
    const before = Number(redis.data.get('taskflow:board:b1:version'));
    redis.data.clear();
    await new Promise((resolve) => setTimeout(resolve, 2));
    emitBoardEvent();
    await cache.settled();
    expect(Number(redis.data.get('taskflow:board:b1:version'))).toBeGreaterThan(before);
  });

  it('Redis down: reads the database, never throws, logs once', async () => {
    const { cache, load, redis, emitBoardEvent } = setup();
    redis.down = true;
    for (let i = 0; i < 3; i += 1) {
      await expect(cache.getBoard(SCOPE, load)).resolves.toEqual({ title: 'v1' });
      emitBoardEvent();
      await expect(cache.settled()).resolves.toBeUndefined();
    }
    expect(load).toHaveBeenCalledTimes(3);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ECONNREFUSED'));
  });

  it('after a lost increment the cache stays unused until old entries have expired', async () => {
    jest.useFakeTimers();
    const { cache, load, redis, change, emitBoardEvent } = setup();
    await cache.getBoard(SCOPE, load);

    change('v2');
    redis.down = true;
    emitBoardEvent();
    await cache.settled();
    redis.down = false; // back, and still holding the entry with the old title

    await expect(cache.getBoard(SCOPE, load)).resolves.toEqual({ title: 'v2' });
    jest.advanceTimersByTime(BOARD_CACHE.ttlSeconds * 1_000);
    await expect(cache.getBoard(SCOPE, load)).resolves.toEqual({ title: 'v2' });
    jest.advanceTimersByTime(BOARD_CACHE.maxLoadMs);
    const calls = load.mock.calls.length;
    redis.data.clear(); // what the TTL did meanwhile
    await cache.getBoard(SCOPE, load);
    await cache.getBoard(SCOPE, load);
    expect(load).toHaveBeenCalledTimes(calls + 1);
  });

  it('does not store a board that took too long to load', async () => {
    jest.useFakeTimers();
    const { cache, load } = setup();
    await cache.getBoard(SCOPE, () => {
      jest.advanceTimersByTime(BOARD_CACHE.maxLoadMs + 1);
      return load();
    });
    await cache.getBoard(SCOPE, load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('a failed load is not cached and reaches the caller', async () => {
    const { cache, load } = setup();
    await expect(cache.getBoard(SCOPE, () => Promise.reject(new Error('404')))).rejects.toThrow(
      '404',
    );
    await expect(cache.getBoard(SCOPE, load)).resolves.toEqual({ title: 'v1' });
  });

  it('another release of the API does not read the entries of this one', async () => {
    const redis = new FakeRedis();
    const first = setup(redis, '1.0.0');
    const second = setup(redis, '1.1.0');
    await first.cache.getBoard(SCOPE, first.load);
    await second.cache.getBoard(SCOPE, second.load);
    expect(second.load).toHaveBeenCalledTimes(1);
  });

  it('without REDIS_URL: no listener, every read is a load', async () => {
    const { cache, load, emitter } = setup(null);
    await cache.getBoard(SCOPE, load);
    await cache.getBoard(SCOPE, load);
    expect(load).toHaveBeenCalledTimes(2);
    expect(cache.enabled).toBe(false);
    expect(Object.values(DOMAIN_EVENTS).every((name) => !emitter.listenerCount(name))).toBe(true);
    expect(() => cache.onApplicationShutdown()).not.toThrow();
  });
});
