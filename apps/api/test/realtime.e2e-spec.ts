import { randomUUID } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import {
  type AccessRevokedReason,
  boardRoom,
  ErrorCode,
  type Role,
  type SocketEnvelope,
} from '@taskflow/shared';
import { RealtimeGateway } from '../src/realtime/realtime.gateway';
import { TEST_JWT_SECRET } from './constants';
import {
  addMember,
  apiCreateBoard,
  apiCreateCard,
  apiCreateList,
  clearEvents,
  closeAllSockets,
  connectExpectingRejection,
  connectSocket,
  createActor,
  createTestApp,
  createWorkspaceWithMembers,
  expectNoEvent,
  joinBoard,
  leaveBoard,
  listen,
  pendingEvents,
  resetDb,
  type TestApp,
  type TestSocket,
  waitForEvent,
  type WorkspaceFixture,
} from './helpers';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MUTATION_HEADER = 'X-Client-Mutation-Id';

/**
 * Socket.IO contract of spec 9 against the real application, a real PostgreSQL and real
 * socket.io-client connections. Covers US-RT-01..04 and the server-side rows R1-R11 of 11.4.
 */
describe('realtime (e2e)', () => {
  let t: TestApp;
  let url: string;

  beforeAll(async () => {
    t = await createTestApp();
    url = await listen(t);
  });
  afterAll(async () => {
    closeAllSockets();
    await t.close();
  });
  afterEach(() => {
    closeAllSockets();
  });
  beforeEach(() => resetDb(t.prisma));

  /** Signs an access token the way the API does, but with a chosen secret / lifetime. */
  function signToken(
    userId: string,
    options: { secret?: string; expiresIn?: number } = {},
  ): Promise<string> {
    return new JwtService({ secret: options.secret ?? TEST_JWT_SECRET }).signAsync(
      { sub: userId, email: 'someone@example.test' },
      { algorithm: 'HS256', expiresIn: options.expiresIn ?? 900 },
    );
  }

  const unauthorized = { message: 'UNAUTHORIZED', data: { code: 'UNAUTHORIZED' } };

  // ---------------------------------------------------------------------------------------------
  describe('handshake (spec 9.1, US-RT-03)', () => {
    it('accepts a valid access token', async () => {
      const user = await createActor(t);
      const socket = await connectSocket(url, user.token);
      expect(socket.connected).toBe(true);
    });

    it('accepts a token with a Bearer prefix', async () => {
      const user = await createActor(t);
      const socket = await connectSocket(url, `Bearer ${user.token}`);
      expect(socket.connected).toBe(true);
    });

    it.each([
      ['no auth object', {}],
      ['an empty token', { token: '' }],
      ['a non-string token', { token: 12345 }],
      ['a garbage token', { token: 'not-a-jwt' }],
    ])('rejects %s with UNAUTHORIZED', async (_label, auth) => {
      expect(await connectExpectingRejection(url, auth)).toEqual(unauthorized);
    });

    it('rejects a token signed with another secret', async () => {
      const user = await createActor(t);
      const token = await signToken(user.id, { secret: 'another-secret-that-is-32-chars-long!!' });
      expect(await connectExpectingRejection(url, { token })).toEqual(unauthorized);
    });

    it('rejects an unsigned (alg none) token', async () => {
      const user = await createActor(t);
      const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
      const token = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ sub: user.id, email: user.email })}.`;
      expect(await connectExpectingRejection(url, { token })).toEqual(unauthorized);
    });

    it('answers an expired token with AUTH_TOKEN_EXPIRED so the client can refresh (AC3)', async () => {
      const user = await createActor(t);
      const token = await signToken(user.id, { expiresIn: -60 });
      expect(await connectExpectingRejection(url, { token })).toEqual({
        message: 'UNAUTHORIZED',
        data: { code: 'AUTH_TOKEN_EXPIRED' },
      });
    });
  });

  // ---------------------------------------------------------------------------------------------
  describe('board:join / board:leave acks (spec 9.2, US-RT-02)', () => {
    let fx: WorkspaceFixture;
    let boardId: string;

    beforeEach(async () => {
      fx = await createWorkspaceWithMembers(t);
      boardId = (await apiCreateBoard(t, fx.owner.token, fx.workspace.id)).id;
    });

    it.each([
      ['OWNER', (f: WorkspaceFixture) => f.owner],
      ['ADMIN', (f: WorkspaceFixture) => f.admins[0]!],
      ['MEMBER', (f: WorkspaceFixture) => f.members[0]!],
    ])('lets a workspace %s join the board room', async (_role, pick) => {
      const socket = await connectSocket(url, pick(fx).token);
      expect(await joinBoard(socket, boardId)).toEqual({ ok: true });
    });

    it('is idempotent: joining twice answers ok both times', async () => {
      const socket = await connectSocket(url, fx.members[0]!.token);
      expect(await joinBoard(socket, boardId)).toEqual({ ok: true });
      expect(await joinBoard(socket, boardId)).toEqual({ ok: true });
    });

    it('answers a non-member and an unknown board with the very same NOT_FOUND', async () => {
      const outsider = await connectSocket(url, fx.outsider.token);
      const foreign = await joinBoard(outsider, boardId);
      const unknown = await joinBoard(outsider, randomUUID());
      expect(foreign).toEqual({
        ok: false,
        error: { code: ErrorCode.NOT_FOUND, message: expect.any(String) },
      });
      expect(unknown).toEqual(foreign);
    });

    it.each([
      ['an empty payload', {}],
      ['a non-uuid boardId', { boardId: 'not-a-uuid' }],
      ['a numeric boardId', { boardId: 42 }],
      ['an object boardId', { boardId: { nested: true } }],
      ['a string instead of an object', 'not-an-object'],
    ])('answers VALIDATION_ERROR for %s', async (_label, payload) => {
      const socket = await connectSocket(url, fx.members[0]!.token);
      const ack: unknown = await socket.timeout(2000).emitWithAck('board:join', payload);
      expect(ack).toEqual({
        ok: false,
        error: { code: ErrorCode.VALIDATION_ERROR, message: expect.any(String) },
      });
    });

    it('answers VALIDATION_ERROR when the payload itself is missing', async () => {
      const socket = await connectSocket(url, fx.members[0]!.token);
      const ack: unknown = await socket.timeout(2000).emitWithAck('board:join');
      expect(ack).toMatchObject({ ok: false, error: { code: ErrorCode.VALIDATION_ERROR } });
    });

    it('stops delivering events after board:leave, and leave is idempotent', async () => {
      const member = await connectSocket(url, fx.members[0]!.token);
      await joinBoard(member, boardId);
      expect(await leaveBoard(member, boardId)).toEqual({ ok: true });
      expect(await leaveBoard(member, boardId)).toEqual({ ok: true });
      expect(await leaveBoard(member, randomUUID())).toEqual({ ok: true });

      await apiCreateList(t, fx.owner.token, boardId);
      await expectNoEvent(member, 250);
    });

    describe('join spam guard', () => {
      /** 60 joins per window are allowed (REALTIME_LIMITS.maxJoinsPerWindow); the 61st is refused. */
      async function exceedJoinLimit() {
        const socket = await connectSocket(url, fx.members[0]!.token);
        const acks = [];
        for (let i = 0; i < 61; i += 1) {
          acks.push(await joinBoard(socket, randomUUID()));
        }
        return acks;
      }

      it('refuses the join that exceeds the per-window limit while earlier ones were answered', async () => {
        const acks = await exceedJoinLimit();
        expect(acks.slice(0, 60).every((ack) => !ack.ok && ack.error.code === 'NOT_FOUND')).toBe(
          true,
        );
        const last = acks[60]!;
        expect(last.ok).toBe(false);
        expect(last).toMatchObject({ ok: false, error: { code: ErrorCode.RATE_LIMITED } });
      });
    });
  });

  // ---------------------------------------------------------------------------------------------
  describe('REST mutation -> socket event (spec 9.3 / 9.4, US-RT-01, R1-R7)', () => {
    let fx: WorkspaceFixture;
    let boardId: string;
    let listA: string;
    let listB: string;
    let cardA: string;
    let ownerTab1: TestSocket;
    let ownerTab2: TestSocket;
    let member: TestSocket;
    let outsider: TestSocket;
    let idleAdmin: TestSocket;

    const owner = () => fx.owner.token;
    const memberToken = () => fx.members[0]!.token;
    const asOwner = (mutationId: string) => ({
      token: owner(),
      headers: { [MUTATION_HEADER]: mutationId },
    });

    beforeEach(async () => {
      fx = await createWorkspaceWithMembers(t);
      boardId = (await apiCreateBoard(t, owner(), fx.workspace.id)).id;
      listA = (await apiCreateList(t, owner(), boardId, { title: 'A' })).id;
      listB = (await apiCreateList(t, owner(), boardId, { title: 'B' })).id;
      cardA = (await apiCreateCard(t, owner(), listA, { title: 'Card A' })).id;

      ownerTab1 = await connectSocket(url, owner());
      ownerTab2 = await connectSocket(url, owner());
      member = await connectSocket(url, memberToken());
      for (const socket of [ownerTab1, ownerTab2, member]) {
        expect(await joinBoard(socket, boardId)).toEqual({ ok: true });
      }
      outsider = await connectSocket(url, fx.outsider.token);
      expect(await joinBoard(outsider, boardId)).toMatchObject({ ok: false });
      // A workspace member who is connected but never joined the board room.
      idleAdmin = await connectSocket(url, fx.admins[0]!.token);
    });

    /** Asserts the envelope of spec 9.3 on one received event. */
    function expectEnvelope<T>(
      envelope: SocketEnvelope<T>,
      expected: { clientMutationId: string | null },
    ): void {
      expect(envelope.eventId).toMatch(UUID_V4);
      expect(envelope.actorId).toBe(fx.owner.id);
      expect(envelope.clientMutationId).toBe(expected.clientMutationId);
      expect(envelope.boardId).toBe(boardId);
      expect(new Date(envelope.occurredAt).toISOString()).toBe(envelope.occurredAt);
      expect(Math.abs(Date.now() - Date.parse(envelope.occurredAt))).toBeLessThan(5000);
    }

    interface Case {
      event: string;
      /** Performs the REST mutation (expects a 2xx) with the given mutation id. */
      run: (mutationId: string) => Promise<unknown>;
      data: unknown;
    }

    const cases: Record<string, () => Case> = {
      'board:updated': () => ({
        event: 'board:updated',
        run: (id) =>
          t.patch(`/boards/${boardId}`, { title: 'Renamed board' }, asOwner(id)).expect(200),
        data: { board: expect.objectContaining({ id: boardId, title: 'Renamed board' }) },
      }),
      'list:created': () => ({
        event: 'list:created',
        run: (id) =>
          t.post(`/boards/${boardId}/lists`, { title: 'New list' }, asOwner(id)).expect(201),
        data: { list: expect.objectContaining({ boardId, title: 'New list' }) },
      }),
      'list:updated': () => ({
        event: 'list:updated',
        run: (id) => t.patch(`/lists/${listA}`, { title: 'Renamed list' }, asOwner(id)).expect(200),
        data: { list: expect.objectContaining({ id: listA, title: 'Renamed list' }) },
      }),
      'list:moved': () => ({
        event: 'list:moved',
        run: (id) =>
          t.post(`/lists/${listA}/move`, { afterListId: listB }, asOwner(id)).expect(200),
        data: { list: expect.objectContaining({ id: listA, boardId }) },
      }),
      'list:deleted': () => ({
        event: 'list:deleted',
        run: (id) => t.delete(`/lists/${listB}`, asOwner(id)).expect(204),
        data: { listId: listB },
      }),
      'card:created': () => ({
        event: 'card:created',
        run: (id) =>
          t.post(`/lists/${listA}/cards`, { title: 'New card' }, asOwner(id)).expect(201),
        data: { card: expect.objectContaining({ listId: listA, boardId, title: 'New card' }) },
      }),
      'card:updated without description': () => ({
        event: 'card:updated',
        run: (id) => t.patch(`/cards/${cardA}`, { title: 'Retitled' }, asOwner(id)).expect(200),
        data: { card: expect.objectContaining({ id: cardA, title: 'Retitled' }) },
      }),
      'card:updated with description': () => ({
        event: 'card:updated',
        run: (id) =>
          t.patch(`/cards/${cardA}`, { description: 'Some **text**' }, asOwner(id)).expect(200),
        data: {
          card: expect.objectContaining({ id: cardA, hasDescription: true }),
          description: 'Some **text**',
        },
      }),
      'card:moved': () => ({
        event: 'card:moved',
        run: (id) =>
          t
            .post(`/cards/${cardA}/move`, { listId: listB, afterCardId: null }, asOwner(id))
            .expect(200),
        data: { card: expect.objectContaining({ id: cardA, listId: listB }), fromListId: listA },
      }),
      'card:deleted': () => ({
        event: 'card:deleted',
        run: (id) => t.delete(`/cards/${cardA}`, asOwner(id)).expect(204),
        data: { cardId: cardA, listId: listA },
      }),
    };

    it.each(Object.keys(cases))(
      '%s reaches the other member with the full envelope and the echoed clientMutationId',
      async (key) => {
        const spec = cases[key]!();
        const mutationId = randomUUID();
        await spec.run(mutationId);

        const envelope = await waitForEvent(member, spec.event);
        expectEnvelope(envelope, { clientMutationId: mutationId });
        expect(envelope.data).toEqual(spec.data);
        if (key === 'card:updated without description') {
          expect(envelope.data).not.toHaveProperty('description');
        }
      },
    );

    it.each(Object.keys(cases))(
      '%s also reaches both tabs of the actor, so the originating tab can drop its echo',
      async (key) => {
        const spec = cases[key]!();
        const mutationId = randomUUID();
        await spec.run(mutationId);

        const [first, second, other] = await Promise.all([
          waitForEvent(ownerTab1, spec.event),
          waitForEvent(ownerTab2, spec.event),
          waitForEvent(member, spec.event),
        ]);
        expect(first.clientMutationId).toBe(mutationId);
        expect(second.clientMutationId).toBe(mutationId);
        expect(second.eventId).toBe(first.eventId);
        expect(other.eventId).toBe(first.eventId);
      },
    );

    it('sends clientMutationId null when the header is absent or not a uuid', async () => {
      await t
        .post(`/boards/${boardId}/lists`, { title: 'No header' }, { token: owner() })
        .expect(201);
      expect((await waitForEvent(member, 'list:created')).clientMutationId).toBeNull();

      await t
        .post(
          `/boards/${boardId}/lists`,
          { title: 'Bad header' },
          { token: owner(), headers: { [MUTATION_HEADER]: 'not-a-uuid' } },
        )
        .expect(201);
      expect((await waitForEvent(member, 'list:created')).clientMutationId).toBeNull();
    });

    it('uses the acting user as actorId, whoever it is', async () => {
      await t
        .post(`/boards/${boardId}/lists`, { title: 'By member' }, { token: memberToken() })
        .expect(201);
      const envelope = await waitForEvent(ownerTab1, 'list:created');
      expect(envelope.actorId).toBe(fx.members[0]!.id);
      expect(envelope.boardId).toBe(boardId);
    });

    it('delivers the events of one board to the rooms of that board only', async () => {
      const otherBoard = (await apiCreateBoard(t, owner(), fx.workspace.id, { title: 'Other' })).id;
      const otherSocket = await connectSocket(url, memberToken());
      await joinBoard(otherSocket, otherBoard);

      await t.post(`/boards/${boardId}/lists`, { title: 'Here' }, { token: owner() }).expect(201);
      await waitForEvent(member, 'list:created');
      await expectNoEvent(otherSocket, 200);
    });

    it('delivers a mutation within one second (latency sanity)', async () => {
      const startedAt = Date.now();
      await t.post(`/boards/${boardId}/lists`, { title: 'Fast' }, { token: owner() }).expect(201);
      await waitForEvent(member, 'list:created', 1000);
      expect(Date.now() - startedAt).toBeLessThan(1000);
    });

    it('delivers events in the order of the mutations', async () => {
      for (const title of ['one', 'two', 'three']) {
        await t.post(`/boards/${boardId}/lists`, { title }, { token: owner() }).expect(201);
      }
      const titles: string[] = [];
      for (let i = 0; i < 3; i += 1) {
        const envelope = await waitForEvent<{ list: { title: string } }>(member, 'list:created');
        titles.push(envelope.data.list.title);
      }
      expect(titles).toEqual(['one', 'two', 'three']);
    });

    it('a non-member and a socket outside the room receive nothing (R7)', async () => {
      await t.post(`/boards/${boardId}/lists`, { title: 'X' }, { token: owner() }).expect(201);
      await t.patch(`/cards/${cardA}`, { title: 'Y' }, { token: owner() }).expect(200);
      await t
        .post(`/cards/${cardA}/move`, { listId: listB, afterCardId: null }, { token: owner() })
        .expect(200);
      await t.patch(`/boards/${boardId}`, { title: 'Z' }, { token: owner() }).expect(200);
      // Sentinel: once the member got the last event, the earlier ones were broadcast as well.
      await waitForEvent(member, 'board:updated');

      await expectNoEvent(outsider, 200);
      await expectNoEvent(idleAdmin, 100);
    });

    describe('no event when the mutation fails or changes nothing (R6)', () => {
      /** A successful mutation after the failing one: if anything was broadcast, it came first. */
      async function expectOnlySentinel(): Promise<void> {
        await t.patch(`/boards/${boardId}`, { title: 'Sentinel' }, { token: owner() }).expect(200);
        for (const socket of [member, ownerTab1, ownerTab2]) {
          const envelope = await waitForEvent<{ board: { title: string } }>(
            socket,
            'board:updated',
          );
          expect(envelope.data.board.title).toBe('Sentinel');
          expect(pendingEvents(socket)).toEqual([]);
        }
        await expectNoEvent(outsider, 100);
      }

      beforeEach(() => {
        for (const socket of [member, ownerTab1, ownerTab2]) {
          clearEvents(socket);
        }
      });

      it('403: a MEMBER may not rename a board of someone else', async () => {
        const res = await t.patch(
          `/boards/${boardId}`,
          { title: 'Hijack' },
          { token: memberToken() },
        );
        expect(res.status).toBe(403);
        expect(res.body).toMatchObject({ error: { code: ErrorCode.FORBIDDEN } });
        await expectOnlySentinel();
      });

      it('403: a MEMBER may not delete a board', async () => {
        const res = await t.delete(`/boards/${boardId}`, { token: memberToken() });
        expect(res.status).toBe(403);
        await expectOnlySentinel();
      });

      it('400: an invalid body', async () => {
        const res = await t.patch(`/boards/${boardId}`, { title: '' }, { token: owner() });
        expect(res.status).toBe(400);
        expect(res.body).toMatchObject({ error: { code: ErrorCode.VALIDATION_ERROR } });
        await expectOnlySentinel();
      });

      it('409 POSITION_CONFLICT on a card move', async () => {
        const res = await t.post(
          `/cards/${cardA}/move`,
          { listId: listB, afterCardId: randomUUID() },
          { token: owner() },
        );
        expect(res.status).toBe(409);
        expect(res.body).toMatchObject({ error: { code: ErrorCode.POSITION_CONFLICT } });
        await expectOnlySentinel();
      });

      it('409 POSITION_CONFLICT on a list move', async () => {
        const res = await t.post(
          `/lists/${listA}/move`,
          { afterListId: randomUUID() },
          { token: owner() },
        );
        expect(res.status).toBe(409);
        expect(res.body).toMatchObject({ error: { code: ErrorCode.POSITION_CONFLICT } });
        await expectOnlySentinel();
      });

      it('422 LIST_BOARD_MISMATCH', async () => {
        const foreignBoard = await apiCreateBoard(t, owner(), fx.workspace.id, {
          title: 'Foreign',
        });
        const foreignList = await apiCreateList(t, owner(), foreignBoard.id);
        const res = await t.post(
          `/cards/${cardA}/move`,
          { listId: foreignList.id, afterCardId: null },
          { token: owner() },
        );
        expect(res.status).toBe(422);
        expect(res.body).toMatchObject({ error: { code: ErrorCode.LIST_BOARD_MISMATCH } });
        await expectOnlySentinel();
      });

      it('200 no-op: moving a card to where it already is', async () => {
        await t
          .post(`/cards/${cardA}/move`, { listId: listA, afterCardId: null }, { token: owner() })
          .expect(200);
        await expectOnlySentinel();
      });

      it('200 no-op: moving a list to where it already is', async () => {
        await t.post(`/lists/${listA}/move`, { afterListId: null }, { token: owner() }).expect(200);
        await expectOnlySentinel();
      });

      it('404: a mutation by a user of another workspace', async () => {
        const other = await createWorkspaceWithMembers(t);
        const res = await t.patch(
          `/cards/${cardA}`,
          { title: 'Nope' },
          { token: other.owner.token },
        );
        expect(res.status).toBe(404);
        await expectOnlySentinel();
      });
    });

    describe('board:deleted (R5)', () => {
      it('reaches the whole room with the board id, then the room is empty', async () => {
        const mutationId = randomUUID();
        await t.delete(`/boards/${boardId}`, asOwner(mutationId)).expect(204);

        for (const socket of [ownerTab1, ownerTab2, member]) {
          const envelope = await waitForEvent(socket, 'board:deleted');
          expectEnvelope(envelope, { clientMutationId: mutationId });
          expect(envelope.data).toEqual({ boardId });
        }
        const server = t.app.get(RealtimeGateway).server;
        expect(await server.in(boardRoom(boardId)).fetchSockets()).toHaveLength(0);
        await expectNoEvent(member, 200);
      });

      it('answers NOT_FOUND to a join of the deleted board', async () => {
        await t.delete(`/boards/${boardId}`, { token: owner() }).expect(204);
        await waitForEvent(member, 'board:deleted');
        expect(await joinBoard(member, boardId)).toMatchObject({
          ok: false,
          error: { code: ErrorCode.NOT_FOUND },
        });
      });
    });

    describe('presence:updated (US-RT-05)', () => {
      async function expectViewers(socket: TestSocket, userIds: string[]): Promise<void> {
        const expected = [...userIds].sort();
        for (;;) {
          const envelope = await waitForEvent<{ boardId: string; userIds: string[] }>(
            socket,
            'presence:updated',
          );
          expect(envelope).toMatchObject({
            eventId: expect.stringMatching(UUID_V4),
            actorId: null,
            clientMutationId: null,
            boardId,
            data: { boardId },
          });
          if (JSON.stringify(envelope.data.userIds) === JSON.stringify(expected)) {
            return;
          }
        }
      }

      it('lists each viewer once, then follows leave, disconnect and removal', async () => {
        const memberId = fx.members[0]!.id;
        await expectViewers(ownerTab1, [fx.owner.id, memberId]);
        await expectViewers(member, [fx.owner.id, memberId]);

        ownerTab2.close(); // the owner still has another tab
        await expectViewers(ownerTab1, [fx.owner.id, memberId]);

        expect(await joinBoard(idleAdmin, boardId)).toEqual({ ok: true });
        await expectViewers(idleAdmin, [fx.owner.id, memberId, fx.admins[0]!.id]);
        await leaveBoard(idleAdmin, boardId);
        await expectViewers(ownerTab1, [fx.owner.id, memberId]);

        clearEvents(member);
        await t
          .delete(`/workspaces/${fx.workspace.id}/members/${memberId}`, { token: owner() })
          .expect(204);
        await expectViewers(ownerTab1, [fx.owner.id]);
        await expectNoEvent(member, 150, 'presence:updated');
      });

      it('is not sent to a non-member or to a member who did not open the board', async () => {
        await expectViewers(ownerTab1, [fx.owner.id, fx.members[0]!.id]);
        await expectNoEvent(outsider, 150, 'presence:updated');
        await expectNoEvent(idleAdmin, 0, 'presence:updated');
      });
    });

    describe('access revoked (US-RT-04, R9)', () => {
      const memberUrl = () => `/workspaces/${fx.workspace.id}/members/${fx.members[0]!.id}`;

      /** The user is told why, their connection stays open (spec 9.4). */
      async function expectRevoked(socket: TestSocket, reason: AccessRevokedReason): Promise<void> {
        const revoked = await waitForEvent<{ workspaceId: string; reason: AccessRevokedReason }>(
          socket,
          'workspace:access_revoked',
        );
        expect(revoked.eventId).toMatch(UUID_V4);
        expect(revoked.boardId).toBeNull();
        expect(revoked.data).toEqual({ workspaceId: fx.workspace.id, reason });
        expect(socket.connected).toBe(true);
      }

      /** After the revocation a legitimate recipient (the admin) is the sentinel. */
      async function expectNoMoreBoardEvents(socket: TestSocket): Promise<void> {
        const admin = await connectSocket(url, fx.admins[0]!.token);
        await joinBoard(admin, boardId);
        await t
          .post(`/lists/${listA}/cards`, { title: 'After revoke' }, { token: owner() })
          .expect(201);
        await waitForEvent(admin, 'card:created');
        await t
          .patch(`/boards/${boardId}`, { title: 'After revoke' }, { token: owner() })
          .expect(200);
        await waitForEvent(admin, 'board:updated');
        expect(pendingEvents(socket)).toEqual([]);
        await expectNoEvent(socket, 150);
      }

      async function expectRejoinRefused(socket: TestSocket): Promise<void> {
        expect(await joinBoard(socket, boardId)).toMatchObject({
          ok: false,
          error: { code: ErrorCode.NOT_FOUND },
        });
      }

      it('REMOVED: the removed member is told, receives no card event any more and cannot re-join', async () => {
        await t.delete(memberUrl(), { token: owner() }).expect(204);

        await expectRevoked(member, 'REMOVED');
        await expectNoMoreBoardEvents(member);
        await expectRejoinRefused(member);

        const server = t.app.get(RealtimeGateway).server;
        const ids = (await server.in(boardRoom(boardId)).fetchSockets()).map((s) => s.id);
        expect(ids).not.toContain(member.id);
        expect(ids).toEqual(expect.arrayContaining([ownerTab1.id!, ownerTab2.id!]));
      });

      it('REMOVED: carries the actor and the echoed clientMutationId; others are not told', async () => {
        const mutationId = randomUUID();
        await t.delete(memberUrl(), asOwner(mutationId)).expect(204);
        const revoked = await waitForEvent(member, 'workspace:access_revoked');
        expect(revoked.actorId).toBe(fx.owner.id);
        expect(revoked.clientMutationId).toBe(mutationId);
        await expectNoEvent(ownerTab1, 150, 'workspace:access_revoked');
        await expectNoEvent(idleAdmin, 50, 'workspace:access_revoked');
      });

      it('LEFT: a member who leaves is cut off the same way', async () => {
        await t.delete(memberUrl(), { token: memberToken() }).expect(204);

        await expectRevoked(member, 'LEFT');
        await expectNoMoreBoardEvents(member);
        await expectRejoinRefused(member);
      });

      it('WORKSPACE_DELETED: every member is told, rooms are emptied and joins answer NOT_FOUND', async () => {
        await t.delete(`/workspaces/${fx.workspace.id}`, { token: owner() }).expect(204);

        await expectRevoked(member, 'WORKSPACE_DELETED');
        await expectRevoked(ownerTab1, 'WORKSPACE_DELETED');
        await expectRevoked(ownerTab2, 'WORKSPACE_DELETED');
        await expectRevoked(idleAdmin, 'WORKSPACE_DELETED');
        // Not a member of the workspace: not told.
        await expectNoEvent(outsider, 150);

        const server = t.app.get(RealtimeGateway).server;
        expect(await server.in(boardRoom(boardId)).fetchSockets()).toHaveLength(0);
        await expectRejoinRefused(member);
      });

      it('a member removed from one workspace keeps the rooms of their other workspace', async () => {
        const otherOwner = await createActor(t);
        const created = await t
          .post('/workspaces', { name: 'Second' }, { token: otherOwner.token })
          .expect(201);
        const otherWorkspaceId = (created.body as { id: string }).id;
        await addMember(t.prisma, otherWorkspaceId, fx.members[0]!.id, 'MEMBER');
        const otherBoard = (await apiCreateBoard(t, otherOwner.token, otherWorkspaceId)).id;
        expect(await joinBoard(member, otherBoard)).toEqual({ ok: true });

        await t.delete(memberUrl(), { token: owner() }).expect(204);
        await expectRevoked(member, 'REMOVED');

        await t
          .post(`/boards/${otherBoard}/lists`, { title: 'Still here' }, { token: otherOwner.token })
          .expect(201);
        const envelope = await waitForEvent(member, 'list:created');
        expect(envelope.boardId).toBe(otherBoard);
      });
    });

    describe('workspace:membership_changed (user room, spec 9.4)', () => {
      const memberUrl = () => `/workspaces/${fx.workspace.id}/members/${fx.members[0]!.id}`;

      async function expectMembership(socket: TestSocket, role: Role): Promise<void> {
        const envelope = await waitForEvent<{ workspaceId: string; role: Role }>(
          socket,
          'workspace:membership_changed',
        );
        expect(envelope.eventId).toMatch(UUID_V4);
        expect(envelope.boardId).toBeNull();
        expect(envelope.data).toEqual({ workspaceId: fx.workspace.id, role });
      }

      it('is sent to the new member when an invitation is accepted', async () => {
        const invitee = await createActor(t);
        const socket = await connectSocket(url, invitee.token);
        const created = await t
          .post(
            `/workspaces/${fx.workspace.id}/invitations`,
            { email: invitee.email, role: 'ADMIN' },
            { token: owner() },
          )
          .expect(201);
        const invitationId = (created.body as { invitation: { id: string } }).invitation.id;
        await t
          .post(`/invitations/${invitationId}/accept`, undefined, { token: invitee.token })
          .expect(200);

        await expectMembership(socket, 'ADMIN');
      });

      it('is sent to the member whose role changed, with the new role and the echoed id', async () => {
        const mutationId = randomUUID();
        await t.patch(memberUrl(), { role: 'ADMIN' }, asOwner(mutationId)).expect(200);
        const envelope = await waitForEvent<{ workspaceId: string; role: Role }>(
          member,
          'workspace:membership_changed',
        );
        expect(envelope.data).toEqual({ workspaceId: fx.workspace.id, role: 'ADMIN' });
        expect(envelope.actorId).toBe(fx.owner.id);
        expect(envelope.clientMutationId).toBe(mutationId);
        // Others are not told about someone else's role.
        await expectNoEvent(idleAdmin, 150, 'workspace:membership_changed');
      });

      it('is not sent when the role does not change', async () => {
        await t.patch(memberUrl(), { role: 'MEMBER' }, { token: owner() }).expect(200);
        await expectNoEvent(member, 200);
      });

      it('is sent to both users of an ownership transfer', async () => {
        await t
          .post(
            `/workspaces/${fx.workspace.id}/transfer-ownership`,
            { userId: fx.admins[0]!.id },
            { token: owner() },
          )
          .expect(200);
        await expectMembership(ownerTab1, 'ADMIN');
        await expectMembership(ownerTab2, 'ADMIN');
        await expectMembership(idleAdmin, 'OWNER');
        await expectNoEvent(member, 150, 'workspace:membership_changed');
      });
    });
  });
});
