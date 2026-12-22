import { randomUUID } from 'node:crypto';
import {
  ErrorCode,
  type NotificationDto,
  notificationDtoSchema,
  type Paginated,
} from '@taskflow/shared';
import { DueSoonScheduler } from '../src/notifications/due-soon.scheduler';
import {
  type Actor,
  apiCreateBoard,
  apiCreateCard,
  apiCreateList,
  closeAllSockets,
  connectSocket,
  createActor,
  createBoardWithLists,
  createTestApp,
  createWorkspaceWithMembers,
  eventually,
  expectError,
  listen,
  registerAndLogin,
  resetDb,
  settle,
  type TestApp,
  uniqueEmail,
  waitForEvent,
  type WorkspaceFixture,
} from './helpers';

/** US-NOTI-01..03 plus the notification triggers of spec 5.7, driven through the REST API. */
describe('notifications (e2e)', () => {
  let t: TestApp;
  let url: string;
  let scheduler: DueSoonScheduler;

  beforeAll(async () => {
    t = await createTestApp();
    url = await listen(t);
    scheduler = t.app.get(DueSoonScheduler);
  });
  afterAll(async () => {
    closeAllSockets();
    await t.close();
  });
  afterEach(() => closeAllSockets());
  beforeEach(() => resetDb(t.prisma));

  async function listOf(token: string, query = ''): Promise<Paginated<NotificationDto>> {
    const res = await t.get(`/notifications${query}`, { token }).expect(200);
    return res.body as Paginated<NotificationDto>;
  }

  async function countOf(userId: string, type?: NotificationDto['type']): Promise<number> {
    return t.prisma.notification.count({ where: { userId, ...(type ? { type } : {}) } });
  }

  /** A workspace (owner, admin, 2 members, outsider) with a board, a list and a card. */
  async function fixture(): Promise<{
    fx: WorkspaceFixture;
    boardId: string;
    listId: string;
    cardId: string;
  }> {
    const fx = await createWorkspaceWithMembers(t, { admins: 1, members: 2 });
    const board = await apiCreateBoard(t, fx.owner.token, fx.workspace.id, { title: 'Roadmap' });
    const list = await apiCreateList(t, fx.owner.token, board.id);
    const card = await apiCreateCard(t, fx.owner.token, list.id, { title: 'Ship it' });
    return { fx, boardId: board.id, listId: list.id, cardId: card.id };
  }

  describe('CARD_ASSIGNED (US-CARD-03 AC1)', () => {
    it('assigning a member creates exactly one CARD_ASSIGNED for them, naming the actor, card and board', async () => {
      const { fx, boardId, cardId } = await fixture();
      const bob = fx.members[0]!;
      await t
        .put(`/cards/${cardId}/assignees/${bob.id}`, undefined, { token: fx.owner.token })
        .expect(204);

      const page = await eventually(
        () => listOf(bob.token),
        (p) => p.items.length > 0,
      );
      expect(page.items).toHaveLength(1);
      const notification = notificationDtoSchema.parse(page.items[0]);
      expect(notification).toMatchObject({
        type: 'CARD_ASSIGNED',
        actor: { id: fx.owner.id, name: 'Owner' },
        workspaceId: fx.workspace.id,
        boardId,
        cardId,
        data: { cardTitle: 'Ship it', boardTitle: 'Roadmap' },
        readAt: null,
      });
    });

    it('a repeated PUT creates no duplicate; unassign + re-assign notifies again', async () => {
      const { fx, cardId } = await fixture();
      const bob = fx.members[0]!;
      const assign = () =>
        t
          .put(`/cards/${cardId}/assignees/${bob.id}`, undefined, { token: fx.owner.token })
          .expect(204);
      await assign();
      await eventually(
        () => countOf(bob.id),
        (n) => n === 1,
      );
      await assign();
      await assign();
      await settle();
      expect(await countOf(bob.id)).toBe(1);

      await t.delete(`/cards/${cardId}/assignees/${bob.id}`, { token: fx.owner.token }).expect(204);
      await settle(100);
      expect(await countOf(bob.id)).toBe(1);
      await assign();
      await eventually(
        () => countOf(bob.id),
        (n) => n === 2,
      );
    });

    it('assigning yourself creates no notification', async () => {
      const { fx, cardId } = await fixture();
      const bob = fx.members[0]!;
      await t
        .put(`/cards/${cardId}/assignees/${bob.id}`, undefined, { token: bob.token })
        .expect(204);
      await settle();
      expect(await t.prisma.notification.count()).toBe(0);
    });

    it('a failed assignment (not a member, 422) creates no notification', async () => {
      const { fx, cardId } = await fixture();
      expectError(
        await t.put(`/cards/${cardId}/assignees/${fx.outsider.id}`, undefined, {
          token: fx.owner.token,
        }),
        422,
        ErrorCode.ASSIGNEE_NOT_MEMBER,
      );
      await settle();
      expect(await t.prisma.notification.count()).toBe(0);
    });
  });

  describe('COMMENT_ADDED (US-CARD-05 AC1)', () => {
    it('notifies assignees and the card creator, minus the author', async () => {
      const { fx, cardId } = await fixture();
      const [m1, m2] = fx.members as [Actor, Actor];
      // m1 and m2 are assigned; the creator is the owner; the admin is unrelated.
      for (const m of [m1, m2]) {
        await t
          .put(`/cards/${cardId}/assignees/${m.id}`, undefined, { token: fx.owner.token })
          .expect(204);
      }
      await eventually(
        () => t.prisma.notification.count(),
        (n) => n === 2,
      );
      await t.prisma.notification.deleteMany();

      await t
        .post(`/cards/${cardId}/comments`, { body: 'Hello team' }, { token: m1.token })
        .expect(201);
      await eventually(
        () => t.prisma.notification.count(),
        (n) => n >= 2,
      );
      await settle();

      const rows = await t.prisma.notification.findMany({ where: { type: 'COMMENT_ADDED' } });
      expect(rows.map((r) => r.userId).sort()).toEqual([m2.id, fx.owner.id].sort());
      expect(rows.every((r) => r.actorId === m1.id)).toBe(true);
      expect(await countOf(fx.admins[0]!.id)).toBe(0);
      expect(await countOf(m1.id)).toBe(0);
      expect(rows[0]!.data).toMatchObject({
        cardTitle: 'Ship it',
        boardTitle: 'Roadmap',
        commentExcerpt: 'Hello team',
      });
    });

    it('truncates the excerpt to 140 characters', async () => {
      const { fx, cardId } = await fixture();
      await t
        .post(
          `/cards/${cardId}/comments`,
          { body: 'word '.repeat(100).trim() },
          { token: fx.members[0]!.token },
        )
        .expect(201);
      const [row] = await eventually(
        () => t.prisma.notification.findMany(),
        (rows) => rows.length > 0,
      );
      expect((row!.data as { commentExcerpt: string }).commentExcerpt.length).toBeLessThanOrEqual(
        140,
      );
    });

    it('the author who is also the only recipient candidate gets nothing', async () => {
      const { fx, cardId } = await fixture();
      await t
        .post(`/cards/${cardId}/comments`, { body: 'note to self' }, { token: fx.owner.token })
        .expect(201);
      await settle();
      expect(await t.prisma.notification.count()).toBe(0);
    });

    it('does not notify an assignee who left the workspace meanwhile', async () => {
      const { fx, cardId } = await fixture();
      const [m1, m2] = fx.members as [Actor, Actor];
      await t
        .put(`/cards/${cardId}/assignees/${m2.id}`, undefined, { token: fx.owner.token })
        .expect(204);
      await eventually(
        () => countOf(m2.id),
        (n) => n === 1,
      );
      await t
        .delete(`/workspaces/${fx.workspace.id}/members/${m2.id}`, { token: fx.owner.token })
        .expect(204);
      await t.prisma.notification.deleteMany();
      await t.post(`/cards/${cardId}/comments`, { body: 'x' }, { token: m1.token }).expect(201);
      await eventually(
        () => countOf(fx.owner.id),
        (n) => n === 1,
      );
      await settle();
      expect(await countOf(m2.id)).toBe(0);
    });
  });

  describe('MENTIONED (US-CARD-07 AC3)', () => {
    /** `[type, userId]` of every notification, once `count` exist and nothing more arrives. */
    async function notified(count: number): Promise<string[][]> {
      await eventually(
        () => t.prisma.notification.count(),
        (n) => n >= count,
      );
      await settle();
      const rows = await t.prisma.notification.findMany();
      return rows.map((row) => [row.type, row.userId]).sort();
    }

    it('the mentioned member gets MENTIONED instead of COMMENT_ADDED; the author never', async () => {
      const { fx, boardId, cardId } = await fixture();
      const [m1, m2] = fx.members as [Actor, Actor];
      // The owner created the card, so without the mention they would get COMMENT_ADDED.
      await t
        .post(
          `/cards/${cardId}/comments`,
          { body: '@Owner @Member 2 look', mentionedUserIds: [fx.owner.id, m2.id, m1.id] },
          { token: m1.token },
        )
        .expect(201);
      expect(await notified(2)).toEqual(
        [
          ['MENTIONED', fx.owner.id],
          ['MENTIONED', m2.id],
        ].sort(),
      );
      const [notification] = (await listOf(m2.token)).items;
      expect(notificationDtoSchema.parse(notification)).toMatchObject({
        type: 'MENTIONED',
        actor: { id: m1.id },
        boardId,
        cardId,
        data: {
          cardTitle: 'Ship it',
          boardTitle: 'Roadmap',
          commentExcerpt: '@Owner @Member 2 look',
        },
      });
    });

    it('the others still get COMMENT_ADDED', async () => {
      const { fx, cardId } = await fixture();
      const [m1, m2] = fx.members as [Actor, Actor];
      await t
        .post(
          `/cards/${cardId}/comments`,
          { body: '@Member 2', mentionedUserIds: [m2.id] },
          { token: m1.token },
        )
        .expect(201);
      expect(await notified(2)).toEqual([
        ['COMMENT_ADDED', fx.owner.id],
        ['MENTIONED', m2.id],
      ]);
    });

    it('an edit notifies only the members it mentions for the first time', async () => {
      const { fx, cardId } = await fixture();
      const [m1, m2] = fx.members as [Actor, Actor];
      const created = await t
        .post(
          `/cards/${cardId}/comments`,
          { body: '@Member 1', mentionedUserIds: [m1.id] },
          { token: fx.owner.token },
        )
        .expect(201);
      expect(await notified(1)).toEqual([['MENTIONED', m1.id]]);

      const commentId = (created.body as { id: string }).id;
      await t
        .patch(
          `/comments/${commentId}`,
          { body: '@Member 1 @Member 2', mentionedUserIds: [m1.id, m2.id] },
          { token: fx.owner.token },
        )
        .expect(200);
      expect(await notified(2)).toEqual(
        [
          ['MENTIONED', m1.id],
          ['MENTIONED', m2.id],
        ].sort(),
      );
    });

    it('mentioning a non-member is refused and notifies nobody', async () => {
      const { fx, cardId } = await fixture();
      expectError(
        await t.post(
          `/cards/${cardId}/comments`,
          { body: '@Outsider', mentionedUserIds: [fx.outsider.id] },
          { token: fx.owner.token },
        ),
        422,
        ErrorCode.TARGET_NOT_MEMBER,
      );
      await settle();
      expect(await t.prisma.notification.count()).toBe(0);
    });
  });

  describe('WORKSPACE_INVITED (US-NOTI-01, US-WS-04)', () => {
    it('inviting an existing account notifies it once', async () => {
      const { fx } = await fixture();
      const existing = await createActor(t, { name: 'Existing' });
      await t
        .post(
          `/workspaces/${fx.workspace.id}/invitations`,
          { email: existing.email, role: 'ADMIN' },
          { token: fx.owner.token },
        )
        .expect(201);
      const page = await eventually(
        () => listOf(existing.token),
        (p) => p.items.length > 0,
      );
      expect(page.items).toHaveLength(1);
      expect(page.items[0]).toMatchObject({
        type: 'WORKSPACE_INVITED',
        actor: { id: fx.owner.id },
        workspaceId: fx.workspace.id,
        boardId: null,
        cardId: null,
        data: { workspaceName: 'Acme', role: 'ADMIN', inviterName: 'Owner' },
      });
    });

    it('registering with an e-mail that has a pending invitation yields the notification', async () => {
      const { fx } = await fixture();
      const email = uniqueEmail('later');
      await t
        .post(
          `/workspaces/${fx.workspace.id}/invitations`,
          { email, role: 'MEMBER' },
          { token: fx.owner.token },
        )
        .expect(201);
      const session = await registerAndLogin(t, { email, name: 'Later' });
      const page = await eventually(
        () => listOf(session.accessToken),
        (p) => p.items.length > 0,
      );
      expect(page.items).toHaveLength(1);
      expect(page.items[0]).toMatchObject({
        type: 'WORKSPACE_INVITED',
        actor: { id: fx.owner.id },
        data: { workspaceName: 'Acme', role: 'MEMBER', inviterName: 'Owner' },
      });
      await settle();
      expect((await listOf(session.accessToken)).items).toHaveLength(1);
    });

    it('inviting an address nobody owns creates no notification', async () => {
      const { fx } = await fixture();
      await t
        .post(
          `/workspaces/${fx.workspace.id}/invitations`,
          { email: uniqueEmail('nobody'), role: 'MEMBER' },
          { token: fx.owner.token },
        )
        .expect(201);
      await settle();
      expect(await t.prisma.notification.count()).toBe(0);
    });
  });

  describe('CARD_DUE_SOON (US-NOTI-03, DueSoonScheduler.runOnce)', () => {
    const HOUR = 3_600_000;

    async function dueCard(
      treeFx: { boardId: string; listId: string; creatorId: string | null },
      data: { title: string; dueAt: Date; completedAt?: Date | null },
    ) {
      return t.prisma.card.create({
        data: {
          boardId: treeFx.boardId,
          listId: treeFx.listId,
          title: data.title,
          position: `b${randomUUID().slice(0, 6)}`,
          createdById: treeFx.creatorId,
          dueAt: data.dueAt,
          completedAt: data.completedAt ?? null,
        },
      });
    }

    it('running twice creates exactly one CARD_DUE_SOON per assignee; far, past and completed cards are skipped', async () => {
      const { fx, boardId, listId } = await fixture();
      const tree = { boardId, listId, creatorId: fx.admins[0]!.id };
      const soon = new Date(Date.now() + 2 * HOUR);
      const assigned = await dueCard(tree, { title: 'assigned', dueAt: soon });
      await t.prisma.cardAssignee.createMany({
        data: fx.members.map((m) => ({ cardId: assigned.id, userId: m.id })),
      });
      const unassigned = await dueCard(tree, { title: 'unassigned', dueAt: soon });
      await dueCard(tree, { title: 'done', dueAt: soon, completedAt: new Date() });
      await dueCard(tree, { title: 'far', dueAt: new Date(Date.now() + 72 * HOUR) });
      await dueCard(tree, { title: 'past', dueAt: new Date(Date.now() - HOUR) });

      expect(await scheduler.runOnce()).toBe(2);
      expect(await scheduler.runOnce()).toBe(0);

      const rows = await t.prisma.notification.findMany({ where: { type: 'CARD_DUE_SOON' } });
      expect(rows.map((r) => `${r.cardId}:${r.userId}`).sort()).toEqual(
        [
          `${assigned.id}:${fx.members[0]!.id}`,
          `${assigned.id}:${fx.members[1]!.id}`,
          // No assignee: the card creator is reminded instead.
          `${unassigned.id}:${fx.admins[0]!.id}`,
        ].sort(),
      );
      expect(rows.every((r) => r.actorId === null)).toBe(true);
      expect(rows.find((r) => r.cardId === assigned.id)!.data).toEqual({
        cardTitle: 'assigned',
        boardTitle: 'Roadmap',
        dueAt: soon.toISOString(),
      });
    });

    it('concurrent runs never double-notify', async () => {
      const { fx } = await fixture();
      const tree = await createBoardWithLists(t.prisma, fx.workspace.id, fx.owner.id, { lists: 1 });
      const soon = new Date(Date.now() + HOUR);
      for (const cardId of tree.cardIds) {
        await t.prisma.card.update({ where: { id: cardId }, data: { dueAt: soon } });
        await t.prisma.cardAssignee.createMany({
          data: fx.members.map((m) => ({ cardId, userId: m.id })),
        });
      }
      const counts = await Promise.all([
        scheduler.runOnce(),
        scheduler.runOnce(),
        scheduler.runOnce(),
      ]);
      expect(counts.reduce((a, b) => a + b, 0)).toBe(tree.cardIds.length);
      const rows = await t.prisma.notification.findMany({ where: { type: 'CARD_DUE_SOON' } });
      expect(rows).toHaveLength(tree.cardIds.length * fx.members.length);
      expect(new Set(rows.map((r) => `${r.cardId}:${r.userId}`)).size).toBe(rows.length);
    });

    it('changing dueAt through the API re-arms the reminder (US-CARD-02 AC3)', async () => {
      const { fx, cardId } = await fixture();
      const bob = fx.members[0]!;
      await t
        .put(`/cards/${cardId}/assignees/${bob.id}`, undefined, { token: fx.owner.token })
        .expect(204);
      await t
        .patch(
          `/cards/${cardId}`,
          { dueAt: new Date(Date.now() + HOUR).toISOString() },
          { token: bob.token },
        )
        .expect(200);
      expect(await scheduler.runOnce()).toBe(1);
      expect(await scheduler.runOnce()).toBe(0);
      expect(await countOf(bob.id, 'CARD_DUE_SOON')).toBe(1);

      await t
        .patch(
          `/cards/${cardId}`,
          { dueAt: new Date(Date.now() + 2 * HOUR).toISOString() },
          { token: bob.token },
        )
        .expect(200);
      expect(await scheduler.runOnce()).toBe(1);
      expect(await countOf(bob.id, 'CARD_DUE_SOON')).toBe(2);
    });

    it('does not remind members who left the workspace after being assigned', async () => {
      const { fx, cardId } = await fixture();
      const [m1, m2] = fx.members as [Actor, Actor];
      await t.prisma.cardAssignee.createMany({
        data: [m1, m2].map((m) => ({ cardId, userId: m.id })),
      });
      await t
        .patch(
          `/cards/${cardId}`,
          { dueAt: new Date(Date.now() + HOUR).toISOString() },
          { token: m1.token },
        )
        .expect(200);
      await t
        .delete(`/workspaces/${fx.workspace.id}/members/${m2.id}`, { token: fx.owner.token })
        .expect(204);
      expect(await scheduler.runOnce()).toBe(1);
      expect(await countOf(m1.id, 'CARD_DUE_SOON')).toBe(1);
      expect(await countOf(m2.id)).toBe(0);
    });

    it('pushes notification:created to the assignee socket with actorId null', async () => {
      const { fx, cardId } = await fixture();
      const bob = fx.members[0]!;
      await t.prisma.cardAssignee.create({ data: { cardId, userId: bob.id } });
      await t
        .patch(
          `/cards/${cardId}`,
          { dueAt: new Date(Date.now() + HOUR).toISOString() },
          { token: bob.token },
        )
        .expect(200);
      const socket = await connectSocket(url, bob.token);
      await scheduler.runOnce();
      const envelope = await waitForEvent<{ notification: NotificationDto }>(
        socket,
        'notification:created',
      );
      expect(envelope.actorId).toBeNull();
      expect(envelope.boardId).toBeNull();
      expect(envelope.data.notification.type).toBe('CARD_DUE_SOON');
    });
  });

  describe('REST API (spec 8.9)', () => {
    let a: Actor;
    let b: Actor;

    beforeEach(async () => {
      a = await createActor(t, { name: 'A' });
      b = await createActor(t, { name: 'B' });
    });

    async function seed(userId: string, count: number): Promise<void> {
      const base = Date.now() - 100_000;
      await t.prisma.notification.createMany({
        data: Array.from({ length: count }, (_v, i) => ({
          userId,
          type: 'CARD_ASSIGNED' as const,
          actorId: b.id,
          data: { cardTitle: `c${i}`, boardTitle: 'b' },
          // Pairs share a createdAt on purpose: the cursor must break ties by id.
          createdAt: new Date(base + Math.floor(i / 2) * 1000),
        })),
      });
    }

    it('answers 401 without a token on every route', async () => {
      for (const res of [
        await t.get('/notifications'),
        await t.get('/notifications/unread-count'),
        await t.patch(`/notifications/${randomUUID()}/read`),
        await t.post('/notifications/read-all'),
      ]) {
        expectError(res, 401, ErrorCode.UNAUTHORIZED);
      }
    });

    it('pages 25 notifications as 20 + 5, newest first, without duplicates or gaps', async () => {
      await seed(a.id, 25);
      const first = await listOf(a.token);
      expect(first.items).toHaveLength(20);
      first.items.forEach((n) => notificationDtoSchema.parse(n));
      expect(first.nextCursor).not.toBeNull();
      const second = await listOf(a.token, `?cursor=${first.nextCursor}`);
      expect(second.items).toHaveLength(5);
      expect(second.nextCursor).toBeNull();

      const all = [...first.items, ...second.items];
      expect(new Set(all.map((n) => n.id)).size).toBe(25);
      const sorted = [...all].sort((x, y) =>
        x.createdAt === y.createdAt ? (x.id < y.id ? 1 : -1) : x.createdAt < y.createdAt ? 1 : -1,
      );
      expect(all.map((n) => n.id)).toEqual(sorted.map((n) => n.id));
    });

    it('returns an empty page for a user without notifications', async () => {
      expect(await listOf(a.token)).toEqual({ items: [], nextCursor: null });
    });

    it.each([
      ['a garbage cursor', '?cursor=garbage'],
      ['limit 0', '?limit=0'],
      ['limit 51', '?limit=51'],
      ['a non-boolean unreadOnly', '?unreadOnly=maybe'],
    ])('answers 400 VALIDATION_ERROR for %s', async (_label, query) => {
      expectError(
        await t.get(`/notifications${query}`, { token: a.token }),
        400,
        ErrorCode.VALIDATION_ERROR,
      );
    });

    it('counts unread, marks one as read idempotently and filters with unreadOnly', async () => {
      await seed(a.id, 5);
      expect(
        (await t.get('/notifications/unread-count', { token: a.token }).expect(200)).body,
      ).toEqual({ count: 5 });

      const first = (await listOf(a.token)).items[0]!;
      const read = await t
        .patch(`/notifications/${first.id}/read`, undefined, { token: a.token })
        .expect(200);
      expect((read.body as NotificationDto).readAt).not.toBeNull();
      const again = await t
        .patch(`/notifications/${first.id}/read`, undefined, { token: a.token })
        .expect(200);
      expect((again.body as NotificationDto).readAt).toBe((read.body as NotificationDto).readAt);

      expect((await t.get('/notifications/unread-count', { token: a.token })).body).toEqual({
        count: 4,
      });
      const unread = await listOf(a.token, '?unreadOnly=true');
      expect(unread.items).toHaveLength(4);
      expect(unread.items.some((n) => n.id === first.id)).toBe(false);
      expect((await listOf(a.token)).items).toHaveLength(5);
    });

    it("read-all marks only the caller's notifications and answers the number updated", async () => {
      await seed(a.id, 3);
      await seed(b.id, 2);
      const res = await t
        .post('/notifications/read-all', undefined, { token: a.token })
        .expect(200);
      expect(res.body).toEqual({ updated: 3 });
      expect((await t.get('/notifications/unread-count', { token: a.token })).body).toEqual({
        count: 0,
      });
      expect((await t.get('/notifications/unread-count', { token: b.token })).body).toEqual({
        count: 2,
      });
      expect((await t.post('/notifications/read-all', undefined, { token: a.token })).body).toEqual(
        { updated: 0 },
      );
    });

    it("answers 404 when marking another user's notification, which stays unread", async () => {
      await seed(b.id, 1);
      const [theirs] = await t.prisma.notification.findMany({ where: { userId: b.id } });
      expectError(
        await t.patch(`/notifications/${theirs!.id}/read`, undefined, { token: a.token }),
        404,
        ErrorCode.NOT_FOUND,
      );
      expect(
        (await t.prisma.notification.findUniqueOrThrow({ where: { id: theirs!.id } })).readAt,
      ).toBeNull();
      expectError(
        await t.patch(`/notifications/${randomUUID()}/read`, undefined, { token: a.token }),
        404,
        ErrorCode.NOT_FOUND,
      );
      expectError(
        await t.patch('/notifications/not-a-uuid/read', undefined, { token: a.token }),
        400,
        ErrorCode.VALIDATION_ERROR,
      );
    });

    it("never lists another user's notifications", async () => {
      await seed(b.id, 3);
      expect(await listOf(a.token)).toEqual({ items: [], nextCursor: null });
    });
  });
});
