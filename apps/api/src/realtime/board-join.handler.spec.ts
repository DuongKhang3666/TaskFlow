import { boardRoom, userRoom } from '@taskflow/shared';
import type { BoardAccess } from '../access/access.types';
import { AppError } from '../common/errors/app-error';
import { BoardAccessTracker } from './board-access-tracker';
import {
  type BoardAccessChecker,
  BoardJoinHandler,
  createJoinGuard,
  type JoinableSocket,
} from './board-join.handler';
import { REALTIME_LIMITS } from './realtime.types';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER_ID = '11111111-1111-4111-8111-222222222222';
const WORKSPACE_ID = '22222222-2222-4222-8222-222222222222';
const BOARD_ID = '33333333-3333-4333-8333-333333333333';

function boardAccess(boardId = BOARD_ID): BoardAccess {
  return { userId: USER_ID, workspaceId: WORKSPACE_ID, role: 'MEMBER', boardId, createdById: null };
}

function fakeSocket(): JoinableSocket {
  const rooms = new Set<string>(['socket-1', userRoom(USER_ID)]);
  const socket: JoinableSocket = {
    id: 'socket-1',
    data: { userId: USER_ID },
    rooms,
    connected: true,
    join: jest.fn((room: string | string[]) => {
      for (const name of Array.isArray(room) ? room : [room]) {
        rooms.add(name);
      }
    }),
    leave: jest.fn((room: string) => {
      rooms.delete(room);
    }),
    disconnect: jest.fn(() => {
      Object.assign(socket, { connected: false });
      return socket as ReturnType<JoinableSocket['disconnect']>;
    }),
  };
  return socket;
}

function uuid(n: number): string {
  return `44444444-4444-4444-8444-${n.toString().padStart(12, '0')}`;
}

function setup(forBoard?: BoardAccessChecker['forBoard']) {
  const tracker = new BoardAccessTracker();
  const access = {
    forBoard: jest.fn<Promise<BoardAccess>, [string, string]>(
      forBoard ?? ((_userId, boardId) => Promise.resolve(boardAccess(boardId))),
    ),
    assert: jest.fn(),
  };
  const logger = { warn: jest.fn(), error: jest.fn() };
  let now = 1_000_000;
  const onJoined = jest.fn();
  const handler = new BoardJoinHandler(access, tracker, logger, () => now, onJoined);
  const socket = fakeSocket();
  const guard = createJoinGuard(now);
  return {
    tracker,
    access,
    logger,
    onJoined,
    handler,
    socket,
    guard,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('BoardJoinHandler.join', () => {
  it('joins the board room of a member and acks ok', async () => {
    const { handler, socket, guard, access, tracker } = setup();

    await expect(handler.join(socket, guard, { boardId: BOARD_ID })).resolves.toEqual({ ok: true });

    expect(access.forBoard).toHaveBeenCalledWith(USER_ID, BOARD_ID);
    expect(access.assert).toHaveBeenCalledWith(boardAccess(), 'board:read');
    expect(socket.rooms.has(boardRoom(BOARD_ID))).toBe(true);
    expect(tracker.boardsOf(WORKSPACE_ID)).toEqual([BOARD_ID]);
    expect(guard.pending).toBe(0);
  });

  it.each([
    ['no payload', undefined],
    ['a non-uuid boardId', { boardId: 'nope' }],
    ['a missing boardId', {}],
    ['a string payload', BOARD_ID],
  ])('answers VALIDATION_ERROR for %s', async (_label, payload) => {
    const { handler, socket, guard, access, logger } = setup();

    const ack = await handler.join(socket, guard, payload);

    expect(ack).toEqual({
      ok: false,
      error: { code: 'VALIDATION_ERROR', message: expect.any(String) },
    });
    expect(access.forBoard).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalled();
  });

  it('answers NOT_FOUND for a non-member or unknown board and does not join', async () => {
    const { handler, socket, guard, logger, onJoined } = setup(() =>
      Promise.reject(AppError.notFound()),
    );

    const ack = await handler.join(socket, guard, { boardId: BOARD_ID });

    expect(ack).toEqual({ ok: false, error: { code: 'NOT_FOUND', message: 'Board not found' } });
    expect(socket.join).not.toHaveBeenCalled();
    expect(onJoined).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('code=NOT_FOUND'));
    expect(logger.error).not.toHaveBeenCalled();
    expect(guard.pending).toBe(0);
  });

  it('answers NOT_FOUND when the permission check throws an AppError', async () => {
    const { handler, socket, guard, access } = setup();
    access.assert.mockImplementation(() => {
      throw AppError.forbidden();
    });

    await expect(handler.join(socket, guard, { boardId: BOARD_ID })).resolves.toEqual({
      ok: false,
      error: { code: 'NOT_FOUND', message: 'Board not found' },
    });
    expect(socket.join).not.toHaveBeenCalled();
  });

  it('fails closed with INTERNAL_ERROR on an unexpected error and logs it', async () => {
    const { handler, socket, guard, logger } = setup(() => Promise.reject(new Error('db down')));

    const ack = await handler.join(socket, guard, { boardId: BOARD_ID });

    expect(ack).toEqual({
      ok: false,
      error: { code: 'INTERNAL_ERROR', message: expect.any(String) },
    });
    expect(socket.join).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining(`boardId=${BOARD_ID}`),
      expect.any(String),
    );
    expect(guard.pending).toBe(0);
  });

  it('acks ok without a query when the socket is already in the room', async () => {
    const { handler, socket, guard, access, onJoined } = setup();
    await handler.join(socket, guard, { boardId: BOARD_ID });

    await expect(handler.join(socket, guard, { boardId: BOARD_ID })).resolves.toEqual({ ok: true });

    expect(access.forBoard).toHaveBeenCalledTimes(1);
    // Presence is announced again: the client asking twice may have lost its list.
    expect(onJoined.mock.calls).toEqual([[BOARD_ID], [BOARD_ID]]);
  });

  it('re-checks access when this user was removed during the query', async () => {
    let calls = 0;
    const ctx = setup(() => {
      calls += 1;
      if (calls === 1) {
        // The member is removed while the first query is in flight.
        ctx.tracker.revokeUser(USER_ID);
        return Promise.resolve(boardAccess());
      }
      return Promise.reject(AppError.notFound());
    });

    const ack = await ctx.handler.join(ctx.socket, ctx.guard, { boardId: BOARD_ID });

    expect(ack).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(calls).toBe(2);
    expect(ctx.socket.join).not.toHaveBeenCalled();
  });

  it('does not re-check when another user was removed during the query', async () => {
    const ctx = setup(() => {
      ctx.tracker.beginCheck(OTHER_USER_ID);
      ctx.tracker.revokeUser(OTHER_USER_ID);
      return Promise.resolve(boardAccess());
    });

    await expect(ctx.handler.join(ctx.socket, ctx.guard, { boardId: BOARD_ID })).resolves.toEqual({
      ok: true,
    });
    expect(ctx.access.forBoard).toHaveBeenCalledTimes(1);
  });

  it('re-checks after a board/workspace deletion during the query, then joins if still allowed', async () => {
    let calls = 0;
    const ctx = setup(() => {
      calls += 1;
      if (calls === 1) {
        ctx.tracker.revokeAll();
      }
      return Promise.resolve(boardAccess());
    });

    await expect(ctx.handler.join(ctx.socket, ctx.guard, { boardId: BOARD_ID })).resolves.toEqual({
      ok: true,
    });
    expect(calls).toBe(2);
  });

  it('answers INTERNAL_ERROR when access keeps changing during every check', async () => {
    const ctx = setup(() => {
      ctx.tracker.revokeUser(USER_ID);
      return Promise.resolve(boardAccess());
    });

    const ack = await ctx.handler.join(ctx.socket, ctx.guard, { boardId: BOARD_ID });

    expect(ack).toMatchObject({ ok: false, error: { code: 'INTERNAL_ERROR' } });
    expect(ctx.access.forBoard).toHaveBeenCalledTimes(REALTIME_LIMITS.maxJoinAttempts);
    expect(ctx.socket.join).not.toHaveBeenCalled();
  });

  it('does not join a socket that disconnected during the query', async () => {
    const ctx = setup(() => {
      Object.assign(ctx.socket, { connected: false });
      return Promise.resolve(boardAccess());
    });

    const ack = await ctx.handler.join(ctx.socket, ctx.guard, { boardId: BOARD_ID });

    expect(ack.ok).toBe(false);
    expect(ctx.socket.join).not.toHaveBeenCalled();
  });

  it('caps the number of board rooms per socket', async () => {
    const { handler, socket, guard } = setup();
    for (let i = 0; i < REALTIME_LIMITS.maxBoardRoomsPerSocket; i += 1) {
      await expect(handler.join(socket, guard, { boardId: uuid(i) })).resolves.toEqual({
        ok: true,
      });
    }

    const ack = await handler.join(socket, guard, { boardId: uuid(999) });

    expect(ack).toEqual({
      ok: false,
      error: { code: 'RATE_LIMITED', message: 'Too many boards joined on this connection' },
    });
  });

  it('caps concurrent pending joins per socket', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { handler, socket, guard } = setup(async (_userId, boardId) => {
      await gate;
      return boardAccess(boardId);
    });

    const pending = Array.from({ length: REALTIME_LIMITS.maxPendingJoinsPerSocket }, (_, i) =>
      handler.join(socket, guard, { boardId: uuid(i) }),
    );
    const rejected = await handler.join(socket, guard, { boardId: uuid(100) });
    release();

    expect(rejected).toEqual({
      ok: false,
      error: { code: 'RATE_LIMITED', message: 'Too many board:join requests in progress' },
    });
    await expect(Promise.all(pending)).resolves.toEqual(pending.map(() => ({ ok: true })));
  });

  it('rate-limits joins per window and resets after the window', async () => {
    const { handler, socket, guard, advance } = setup(() => Promise.reject(AppError.notFound()));
    for (let i = 0; i < REALTIME_LIMITS.maxJoinsPerWindow; i += 1) {
      await handler.join(socket, guard, { boardId: uuid(i) });
    }

    await expect(handler.join(socket, guard, { boardId: uuid(500) })).resolves.toEqual({
      ok: false,
      error: { code: 'RATE_LIMITED', message: 'Too many board:join requests' },
    });

    advance(REALTIME_LIMITS.joinWindowMs);
    await expect(handler.join(socket, guard, { boardId: uuid(501) })).resolves.toMatchObject({
      error: { code: 'NOT_FOUND' },
    });
  });

  it('counts invalid packets and room re-joins in the window too', async () => {
    const { handler, socket, guard, access } = setup();
    await handler.join(socket, guard, { boardId: BOARD_ID });
    for (let i = 1; i < REALTIME_LIMITS.maxJoinsPerWindow; i += 1) {
      await handler.join(socket, guard, i % 2 === 0 ? { boardId: 'nope' } : { boardId: BOARD_ID });
    }

    await expect(handler.join(socket, guard, { boardId: uuid(1) })).resolves.toMatchObject({
      error: { code: 'RATE_LIMITED' },
    });
    await expect(handler.join(socket, guard, 'garbage')).resolves.toMatchObject({
      error: { code: 'RATE_LIMITED' },
    });
    expect(access.forBoard).toHaveBeenCalledTimes(1);
  });

  it('logs a rate-limit rejection at most once per window', async () => {
    const { handler, socket, guard, logger, advance } = setup();
    for (let i = 0; i < REALTIME_LIMITS.maxJoinsPerWindow; i += 1) {
      await handler.join(socket, guard, { boardId: BOARD_ID });
    }
    logger.warn.mockClear();

    for (let i = 0; i < 50; i += 1) {
      await handler.join(socket, guard, { boardId: 'nope' });
    }
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('code=RATE_LIMITED'));

    advance(REALTIME_LIMITS.joinWindowMs);
    for (let i = 0; i <= REALTIME_LIMITS.maxJoinsPerWindow + 10; i += 1) {
      await handler.join(socket, guard, { boardId: BOARD_ID });
    }
    expect(logger.warn).toHaveBeenCalledTimes(2);
  });

  it('disconnects a socket that sends more than 10x the window limit', async () => {
    const { handler, socket, guard, logger } = setup();
    const limit = REALTIME_LIMITS.disconnectAfterJoinsPerWindow;
    expect(limit).toBe(REALTIME_LIMITS.maxJoinsPerWindow * 10);
    for (let i = 0; i < limit; i += 1) {
      await handler.join(socket, guard, { boardId: 'nope' });
    }
    expect(socket.disconnect).not.toHaveBeenCalled();

    await expect(handler.join(socket, guard, { boardId: 'nope' })).resolves.toMatchObject({
      error: { code: 'RATE_LIMITED' },
    });
    await handler.join(socket, guard, { boardId: 'nope' });

    expect(socket.disconnect).toHaveBeenCalledTimes(1);
    expect(socket.disconnect).toHaveBeenCalledWith(true);
    expect(logger.warn).toHaveBeenLastCalledWith(expect.stringContaining('disconnecting'));
  });
});

describe('BoardJoinHandler.leave', () => {
  it('leaves the room and acks ok', async () => {
    const { handler, socket, guard } = setup();
    await handler.join(socket, guard, { boardId: BOARD_ID });

    expect(handler.leave(socket, { boardId: BOARD_ID })).toEqual({ ok: true });
    expect(socket.rooms.has(boardRoom(BOARD_ID))).toBe(false);
  });

  it('acks ok for an invalid payload without leaving anything', () => {
    const { handler, socket } = setup();

    expect(handler.leave(socket, { boardId: 'nope' })).toEqual({ ok: true });
    expect(socket.leave).not.toHaveBeenCalled();
    expect(socket.rooms.has(userRoom(USER_ID))).toBe(true);
  });
});
