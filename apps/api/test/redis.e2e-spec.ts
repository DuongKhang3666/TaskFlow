import { randomUUID } from 'node:crypto';
import { type BoardDetailDto, boardDetailDtoSchema, type NotificationDto } from '@taskflow/shared';
import type { Redis } from 'ioredis';
import { BoardCache, CACHE_REDIS } from '../src/cache/board-cache';
import { DOMAIN_EVENTS } from '../src/events/domain-events';
import { baseEvent, DomainEvents } from '../src/events/domain-events.service';
import { RealtimeGateway } from '../src/realtime/realtime.gateway';
import {
  type Actor,
  addMember,
  apiCreateBoard,
  apiCreateCard,
  apiCreateLabel,
  apiCreateList,
  closeAllSockets,
  connectSocket,
  createActor,
  createTestApp,
  createWorkspaceWithMembers,
  eventually,
  expectNoEvent,
  joinBoard,
  leaveBoard,
  listen,
  resetDb,
  startTcpProxy,
  type TcpProxy,
  type TestApp,
  type TestSocket,
  waitForEvent,
  type WorkspaceFixture,
} from './helpers';

type PresencePayload = { boardId: string; userIds: string[] };

/**
 * Optional Redis (ADR-30, ADR-31): two API instances share one Redis and one database.
 * Needs a real Redis: `REDIS_URL_TEST=redis://localhost:6379 pnpm api test:e2e`. Without that
 * variable only the "Redis is unreachable" group runs and the others are reported as skipped.
 */
const REDIS_URL = process.env.REDIS_URL_TEST;
const describeWithRedis = REDIS_URL ? describe : describe.skip;

function detailOf(body: unknown): BoardDetailDto {
  return boardDetailDtoSchema.parse(body);
}

async function readBoard(t: TestApp, token: string, boardId: string): Promise<BoardDetailDto> {
  return detailOf((await t.get(`/boards/${boardId}`, { token }).expect(200)).body);
}

/** The latest list wins: earlier ones may still be on their way. */
async function waitForViewers(socket: TestSocket, userIds: string[]): Promise<void> {
  const expected = [...userIds].sort();
  for (;;) {
    const { data } = await waitForEvent<PresencePayload>(socket, 'presence:updated');
    if (JSON.stringify(data.userIds) === JSON.stringify(expected)) {
      return;
    }
  }
}

async function cacheReady(t: TestApp): Promise<void> {
  const redis = t.app.get<Redis>(CACHE_REDIS);
  const status = await eventually(
    () => Promise.resolve(redis.status),
    (value) => value === 'ready',
  );
  expect(status).toBe('ready');
}

describeWithRedis('two API instances sharing Redis (e2e, needs REDIS_URL_TEST)', () => {
  let a: TestApp;
  let b: TestApp;
  /** Same database, no Redis: what the answer has to be. */
  let plain: TestApp;
  let urlA: string;
  let urlB: string;
  let fx: WorkspaceFixture;
  let boardId: string;
  let listId: string;
  let cardId: string;
  let bob: Actor;

  beforeAll(async () => {
    a = await createTestApp({ env: { REDIS_URL } });
    b = await createTestApp({ env: { REDIS_URL } });
    plain = await createTestApp();
    urlA = await listen(a);
    urlB = await listen(b);
    await Promise.all([cacheReady(a), cacheReady(b)]);
    for (const t of [a, b]) {
      const { adapter } = t.app.get(RealtimeGateway).server.of('/');
      const instances = await eventually(
        () => adapter.serverCount().catch(() => 0),
        (count) => count >= 2,
      );
      expect(instances).toBeGreaterThanOrEqual(2);
    }
  });
  afterAll(async () => {
    closeAllSockets();
    await Promise.all([a.close(), b.close(), plain.close()]);
  });
  afterEach(() => closeAllSockets());
  beforeEach(async () => {
    await resetDb(a.prisma);
    fx = await createWorkspaceWithMembers(a, { admins: 1, members: 2 });
    bob = fx.members[0]!;
    boardId = (await apiCreateBoard(a, fx.owner.token, fx.workspace.id)).id;
    listId = (await apiCreateList(a, fx.owner.token, boardId)).id;
    cardId = (await apiCreateCard(a, fx.owner.token, listId)).id;
  });

  async function viewer(url: string, actor: Actor): Promise<TestSocket> {
    const socket = await connectSocket(url, actor.token);
    expect(await joinBoard(socket, boardId)).toEqual({ ok: true });
    return socket;
  }

  describe('Socket.IO adapter', () => {
    it('a change made through A reaches the viewers of B once, and their user rooms', async () => {
      const onA = await viewer(urlA, fx.owner);
      const onB = await viewer(urlB, bob);
      const mutationId = randomUUID();
      await a
        .post(
          `/lists/${listId}/cards`,
          { title: 'From A' },
          { token: fx.owner.token, headers: { 'X-Client-Mutation-Id': mutationId } },
        )
        .expect(201);
      const atA = await waitForEvent(onA, 'card:created');
      const atB = await waitForEvent(onB, 'card:created');
      expect(atB).toEqual(atA);
      expect(atB.clientMutationId).toBe(mutationId);

      await a
        .put(`/cards/${cardId}/assignees/${bob.id}`, undefined, { token: fx.owner.token })
        .expect(204);
      const noti = await waitForEvent<{ notification: NotificationDto }>(
        onB,
        'notification:created',
      );
      expect(noti.data.notification.type).toBe('CARD_ASSIGNED');
      await expectNoEvent(onB, 150, 'card:created');
    });

    it('presence lists the viewers of both instances and follows join, leave and disconnect', async () => {
      const onA = await viewer(urlA, fx.owner);
      await waitForViewers(onA, [fx.owner.id]);
      const onB = await viewer(urlB, bob);
      await waitForViewers(onA, [fx.owner.id, bob.id]);
      await waitForViewers(onB, [fx.owner.id, bob.id]);

      const secondTab = await viewer(urlA, bob);
      await waitForViewers(secondTab, [fx.owner.id, bob.id]);
      secondTab.close();
      await waitForViewers(onA, [fx.owner.id, bob.id]);

      expect(await leaveBoard(onB, boardId)).toEqual({ ok: true });
      await waitForViewers(onA, [fx.owner.id]);
      expect(await joinBoard(onB, boardId)).toEqual({ ok: true });
      await waitForViewers(onA, [fx.owner.id, bob.id]);
      onB.close();
      await waitForViewers(onA, [fx.owner.id]);
    });

    it('a member removed through A is cut off on both instances', async () => {
      const onA = await viewer(urlA, fx.owner);
      const bobOnA = await viewer(urlA, bob);
      const bobOnB = await viewer(urlB, bob);
      await waitForViewers(onA, [fx.owner.id, bob.id]);

      await a
        .delete(`/workspaces/${fx.workspace.id}/members/${bob.id}`, { token: fx.owner.token })
        .expect(204);
      await waitForEvent(bobOnA, 'workspace:access_revoked');
      await waitForEvent(bobOnB, 'workspace:access_revoked');
      await waitForViewers(onA, [fx.owner.id]);

      // Whichever instance the next changes go through.
      await apiCreateCard(a, fx.owner.token, listId, { title: 'Secret 1' });
      await apiCreateCard(b, fx.owner.token, listId, { title: 'Secret 2' });
      await waitForEvent(onA, 'card:created');
      await waitForEvent(onA, 'card:created');
      for (const socket of [bobOnA, bobOnB]) {
        await expectNoEvent(socket, 100, 'card:created');
        await expectNoEvent(socket, 0, 'presence:updated');
        expect(await joinBoard(socket, boardId)).toMatchObject({ ok: false });
      }
    });

    it.each(['board', 'workspace'] as const)(
      'deleting the %s through A empties the room on B',
      async (what) => {
        const onB = await viewer(urlB, bob);
        const path = what === 'board' ? `/boards/${boardId}` : `/workspaces/${fx.workspace.id}`;
        await a.delete(path, { token: fx.owner.token }).expect(204);
        await waitForEvent(onB, what === 'board' ? 'board:deleted' : 'workspace:access_revoked');
        const { server } = b.app.get(RealtimeGateway);
        const left = await eventually(
          () => server.local.in(`board:${boardId}`).fetchSockets(),
          (sockets) => sockets.length === 0,
        );
        expect(left).toEqual([]);
      },
    );
  });

  describe('board detail cache', () => {
    /** Written behind the API's back, so no event retires the cached board. */
    async function poison(): Promise<void> {
      await a.prisma.board.update({ where: { id: boardId }, data: { title: 'Not announced' } });
    }

    it('B answers from what A stored, and myRole stays personal', async () => {
      await readBoard(a, fx.owner.token, boardId);
      await poison();
      const cached = await readBoard(b, bob.token, boardId);
      expect(cached.board.title).toBe('Board');
      expect(cached.myRole).toBe('MEMBER');
      expect((await readBoard(b, fx.owner.token, boardId)).myRole).toBe('OWNER');
      expect((await readBoard(plain, bob.token, boardId)).board.title).toBe('Not announced');
    });

    it('access is checked on every read, cached or not', async () => {
      await readBoard(a, fx.owner.token, boardId);
      await b.get(`/boards/${boardId}`, { token: fx.outsider.token }).expect(404);
      await b.get(`/boards/${boardId}`).expect(401);
      await a
        .delete(`/workspaces/${fx.workspace.id}/members/${bob.id}`, { token: fx.owner.token })
        .expect(204);
      await b.get(`/boards/${boardId}`, { token: bob.token }).expect(404);
    });

    it('after each kind of mutation through A, the very next read through B is up to date', async () => {
      const token = fx.owner.token;
      const other = await apiCreateList(a, token, boardId, { title: 'Other' });
      const label = await apiCreateLabel(a, token, boardId);
      const carol = fx.members[1]!;
      let comment = '';
      const invitee = await createActor(a);
      const steps: Array<[string, () => Promise<unknown>]> = [
        ['board.updated', () => a.patch(`/boards/${boardId}`, { title: 'T2' }, { token })],
        ['list.created', () => a.post(`/boards/${boardId}/lists`, { title: 'L' }, { token })],
        ['list.updated', () => a.patch(`/lists/${listId}`, { title: 'L2' }, { token })],
        ['list.moved', () => a.post(`/lists/${listId}/move`, { afterListId: other.id }, { token })],
        ['card.created', () => a.post(`/lists/${listId}/cards`, { title: 'C' }, { token })],
        [
          'card.updated',
          () => a.patch(`/cards/${cardId}`, { title: 'C2', description: 'D' }, { token }),
        ],
        [
          'card.moved',
          () => a.post(`/cards/${cardId}/move`, { listId: other.id, afterCardId: null }, { token }),
        ],
        [
          'card.assignee_added',
          () => a.put(`/cards/${cardId}/assignees/${carol.id}`, undefined, { token }),
        ],
        [
          'card.assignee_removed',
          () => a.delete(`/cards/${cardId}/assignees/${carol.id}`, { token }),
        ],
        [
          'card.label_added',
          () => a.put(`/cards/${cardId}/labels/${label.id}`, undefined, { token }),
        ],
        ['card.label_removed', () => a.delete(`/cards/${cardId}/labels/${label.id}`, { token })],
        ['label.created', () => a.post(`/boards/${boardId}/labels`, { color: 'SKY' }, { token })],
        ['label.updated', () => a.patch(`/labels/${label.id}`, { name: 'Bug' }, { token })],
        ['label.deleted', () => a.delete(`/labels/${label.id}`, { token })],
        [
          'comment.created',
          async () => {
            const res = await a.post(`/cards/${cardId}/comments`, { body: 'Hi' }, { token });
            comment = (res.body as { id: string }).id;
            return res;
          },
        ],
        ['comment.deleted', () => a.delete(`/comments/${comment}`, { token })],
        ['card.deleted', () => a.delete(`/cards/${cardId}`, { token })],
        ['list.deleted', () => a.delete(`/lists/${other.id}`, { token })],
        [
          'workspace.member_role_changed',
          () =>
            a.patch(
              `/workspaces/${fx.workspace.id}/members/${carol.id}`,
              { role: 'ADMIN' },
              { token },
            ),
        ],
        [
          'workspace.member_removed',
          () => a.delete(`/workspaces/${fx.workspace.id}/members/${carol.id}`, { token }),
        ],
        [
          'workspace.member_added',
          async () => {
            const res = await a.post(
              `/workspaces/${fx.workspace.id}/invitations`,
              { email: invitee.email, role: 'MEMBER' },
              { token },
            );
            const { id } = (res.body as { invitation: { id: string } }).invitation;
            return a.post(`/invitations/${id}/accept`, undefined, { token: invitee.token });
          },
        ],
        [
          'workspace.ownership_transferred',
          () =>
            a.post(
              `/workspaces/${fx.workspace.id}/transfer-ownership`,
              { userId: fx.admins[0]!.id },
              { token },
            ),
        ],
      ];
      for (const [event, mutate] of steps) {
        const before = await readBoard(b, token, boardId); // cached now
        const res = (await mutate()) as { status: number };
        expect([event, res.status < 300]).toEqual([event, true]);
        const after = await readBoard(b, token, boardId);
        const truth = await readBoard(plain, token, boardId);
        expect([event, after]).toEqual([event, truth]);
        expect([event, after]).not.toEqual([event, before]);
      }
    });

    it('checklist.changed refreshes the card counters, although cards.updated_at stays the same', async () => {
      const { token, id } = fx.owner;
      expect((await readBoard(b, token, boardId)).cards[0]).toMatchObject({ checklistTotal: 0 });
      await a.prisma.checklistItem.create({
        data: { cardId, title: 'Step', done: true, position: 'a0' },
      });
      a.app.get(DomainEvents).emit(DOMAIN_EVENTS.CHECKLIST_CHANGED, {
        ...baseEvent(
          { actorId: id, clientMutationId: null },
          { workspaceId: fx.workspace.id, boardId },
        ),
        cardId,
        items: [],
      });
      await a.app.get(BoardCache).settled();
      expect((await readBoard(b, token, boardId)).cards[0]).toMatchObject({
        checklistTotal: 1,
        checklistDone: 1,
      });
    });

    it('stays correct while many writers and readers use both instances', async () => {
      const token = fx.owner.token;
      await Promise.all(
        [a, b].map(async (t, instance) => {
          for (let i = 0; i < 15; i += 1) {
            const title = `card ${instance}-${i}`;
            await apiCreateCard(t, token, listId, { title });
            const reader = i % 2 === 0 ? a : b;
            const titles = (await readBoard(reader, token, boardId)).cards.map((c) => c.title);
            expect(titles).toContain(title);
          }
        }),
      );
      expect(await readBoard(a, token, boardId)).toEqual(await readBoard(plain, token, boardId));
    });
  });

  describe('Redis fails while the API is running', () => {
    let proxy: TcpProxy;
    let c: TestApp;

    beforeEach(async () => {
      const target = new URL(REDIS_URL!);
      proxy = await startTcpProxy(target.hostname, Number(target.port || 6379));
      const url = new URL(REDIS_URL!);
      url.hostname = '127.0.0.1';
      url.port = String(proxy.port);
      c = await createTestApp({ env: { REDIS_URL: url.toString() } });
      await cacheReady(c);
    });
    afterEach(async () => {
      await c.close();
      await proxy.close();
    });

    it('a change made during an outage is not hidden by the old entry afterwards', async () => {
      const { token } = fx.owner;
      await readBoard(c, token, boardId);
      proxy.cut();
      await c.patch(`/boards/${boardId}`, { title: 'During outage' }, { token }).expect(200);
      expect((await readBoard(c, token, boardId)).board.title).toBe('During outage');
      proxy.restore();
      await cacheReady(c);
      expect((await readBoard(c, token, boardId)).board.title).toBe('During outage');
    });

    it('a hanging Redis costs a request a fraction of a second, not the request', async () => {
      const { token } = fx.owner;
      await readBoard(c, token, boardId);
      proxy.freeze(true);
      const startedAt = Date.now();
      await c.patch(`/boards/${boardId}`, { title: 'Hanging' }, { token }).expect(200);
      expect((await readBoard(c, token, boardId)).board.title).toBe('Hanging');
      expect(Date.now() - startedAt).toBeLessThan(2_000);
      proxy.freeze(false);
    });
  });
});

/** No Redis needed: nothing listens on the port. */
describe('REDIS_URL is set but Redis is unreachable (e2e)', () => {
  it('boots, serves REST and sockets of this instance, and closes without unhandled rejections', async () => {
    const closed = await startTcpProxy('127.0.0.1', 1);
    await closed.close();
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    try {
      const t = await createTestApp({ env: { REDIS_URL: `redis://127.0.0.1:${closed.port}` } });
      await resetDb(t.prisma);
      const url = await listen(t);
      const owner = await createActor(t);
      const bob = await createActor(t);
      const workspace = await t
        .post('/workspaces', { name: 'Solo' }, { token: owner.token })
        .expect(201);
      const workspaceId = (workspace.body as { id: string }).id;
      await addMember(t.prisma, workspaceId, bob.id, 'MEMBER');
      const board = await apiCreateBoard(t, owner.token, workspaceId);

      const ownerSocket = await connectSocket(url, owner.token);
      const bobSocket = await connectSocket(url, bob.token);
      await joinBoard(ownerSocket, board.id);
      await joinBoard(bobSocket, board.id);
      await waitForViewers(ownerSocket, [owner.id, bob.id]);

      const list = await apiCreateList(t, owner.token, board.id);
      await waitForEvent(bobSocket, 'list:created');
      expect((await readBoard(t, owner.token, board.id)).lists.map((l) => l.id)).toEqual([list.id]);

      await t
        .delete(`/workspaces/${workspaceId}/members/${bob.id}`, { token: owner.token })
        .expect(204);
      await waitForEvent(bobSocket, 'workspace:access_revoked');
      await waitForViewers(ownerSocket, [owner.id]);
      await apiCreateList(t, owner.token, board.id);
      await waitForEvent(ownerSocket, 'list:created');
      await expectNoEvent(bobSocket, 100, 'list:created');

      closeAllSockets();
      const startedAt = Date.now();
      await t.close();
      expect(Date.now() - startedAt).toBeLessThan(5_000);
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});
