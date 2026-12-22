import { PRESENCE, PresencePublisher } from './presence';

const BOARD = 'board-1';
const OTHER = 'board-2';

function setup() {
  const viewers = new Map<string, string[]>();
  const published: Array<{ boardId: string; userIds: string[]; scope: string }> = [];
  const io = {
    viewersOf: jest.fn((boardId: string, _scope: 'cluster' | 'local') =>
      Promise.resolve(viewers.get(boardId) ?? []),
    ),
    publish: jest.fn((boardId: string, userIds: string[], scope: string) => {
      published.push({ boardId, userIds, scope });
    }),
  };
  const logger = { debug: jest.fn(), error: jest.fn() };
  return { viewers, published, io, logger, presence: new PresencePublisher(io, logger) };
}

const tick = (ms: number = PRESENCE.debounceMs) => jest.advanceTimersByTimeAsync(ms);

describe('PresencePublisher (US-RT-05)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('publishes the distinct users of the room: several tabs count once', async () => {
    const { viewers, published, presence } = setup();
    viewers.set(BOARD, ['u2', 'u1', 'u2']);

    presence.schedule(BOARD);
    expect(published).toEqual([]);
    await tick();

    expect(published).toEqual([{ boardId: BOARD, userIds: ['u1', 'u2'], scope: 'cluster' }]);
  });

  it('turns a burst into one event per board, sent at most one window after the first change', async () => {
    const { viewers, published, io, presence } = setup();
    viewers.set(BOARD, ['u1']);
    viewers.set(OTHER, ['u2']);

    for (let i = 0; i < 9; i += 1) {
      presence.schedule(BOARD);
      presence.schedule(OTHER);
      await tick(PRESENCE.debounceMs / 10);
    }
    expect(published).toEqual([]);
    await tick(PRESENCE.debounceMs / 10);

    expect(published.map((event) => event.boardId)).toEqual([BOARD, OTHER]);
    expect(io.viewersOf).toHaveBeenCalledTimes(2);
  });

  it('emits nothing to an empty room', async () => {
    const { io, presence } = setup();
    presence.schedule(BOARD);
    await tick();
    expect(io.viewersOf).toHaveBeenCalledTimes(1);
    expect(io.publish).not.toHaveBeenCalled();
  });

  it('never overlaps two counts of a board: a change during a slow count is published after it', async () => {
    const { io, published, presence } = setup();
    let finishFirst: (users: string[]) => void = () => undefined;
    io.viewersOf
      .mockImplementationOnce(() => new Promise((resolve) => (finishFirst = resolve)))
      .mockResolvedValueOnce(['u1', 'u2']);

    presence.schedule(BOARD);
    await tick();
    presence.schedule(BOARD);
    await tick();
    expect(io.viewersOf).toHaveBeenCalledTimes(1);
    finishFirst(['u1']);
    await tick();

    expect(published.map((event) => event.userIds)).toEqual([['u1'], ['u1', 'u2']]);
  });

  it('falls back to the viewers of this instance and retries when the cluster does not answer', async () => {
    const { io, published, presence } = setup();
    let redisUp = false;
    io.viewersOf.mockImplementation((_boardId, scope) => {
      if (scope === 'local') return Promise.resolve(['u1']);
      return redisUp ? Promise.resolve(['u1', 'u2']) : Promise.reject(new Error('timeout'));
    });

    presence.schedule(BOARD);
    await tick();
    expect(published).toEqual([{ boardId: BOARD, userIds: ['u1'], scope: 'local' }]);

    // A real change does not wait for the slow retry.
    presence.schedule(BOARD);
    await tick();
    expect(published).toHaveLength(2);

    redisUp = true;
    await tick(PRESENCE.retryMs);
    expect(published.at(-1)).toEqual({ boardId: BOARD, userIds: ['u1', 'u2'], scope: 'cluster' });
    await tick(PRESENCE.retryMs * 3);
    expect(published).toHaveLength(3);
  });

  it('stops retrying when nobody is left', async () => {
    const { io, presence } = setup();
    io.viewersOf.mockImplementation((_boardId, scope) =>
      scope === 'local' ? Promise.resolve([]) : Promise.reject(new Error('timeout')),
    );
    presence.schedule(BOARD);
    await tick();
    await tick(PRESENCE.retryMs * 2);
    expect(io.viewersOf).toHaveBeenCalledTimes(2);
    expect(io.publish).not.toHaveBeenCalled();
  });

  it('logs an unexpected failure instead of rejecting', async () => {
    const { io, logger, presence } = setup();
    io.viewersOf.mockRejectedValue(new Error('socket layer down'));
    presence.schedule(BOARD);
    await tick();
    expect(logger.error).toHaveBeenCalledTimes(1);
  });

  it('close() cancels what is scheduled, ignores later changes and a count still running', async () => {
    const { io, presence } = setup();
    let finish: (users: string[]) => void = () => undefined;
    io.viewersOf.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    presence.schedule(BOARD);
    await tick();
    presence.schedule(OTHER);

    presence.close();
    presence.schedule(BOARD);
    finish(['u1']);
    await tick(1_000);

    expect(io.viewersOf).toHaveBeenCalledTimes(1);
    expect(io.publish).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });
});
