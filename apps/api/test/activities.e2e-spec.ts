import { randomUUID } from 'node:crypto';
import { type ActivityDto, activityDtoSchema, ErrorCode, type Paginated } from '@taskflow/shared';
import { ActivitiesService } from '../src/activities/activities.service';
import type { BaseDomainEvent } from '../src/events/domain-events';
import {
  apiCreateBoard,
  apiCreateCard,
  apiCreateLabel,
  apiCreateList,
  closeAllSockets,
  connectSocket,
  createTestApp,
  createWorkspaceWithMembers,
  eventually,
  expectError,
  expectNoEvent,
  joinBoard,
  listen,
  resetDb,
  settle,
  type TestApp,
  waitForEvent,
  type WorkspaceFixture,
} from './helpers';

const MUTATION_HEADER = 'X-Client-Mutation-Id';

/**
 * Activity log (WP 3.2, US-ACT-01): rows are written by a listener after the commit of the
 * mutation, so every assertion about a row first waits (`eventually`) for it to exist.
 */
describe('activities (e2e)', () => {
  let t: TestApp;
  let url: string;
  let fx: WorkspaceFixture;
  let boardId: string;
  let listId: string;
  let list2Id: string;
  let cardId: string;

  beforeAll(async () => {
    t = await createTestApp();
    url = await listen(t);
  });
  afterAll(async () => {
    closeAllSockets();
    await t.close();
  });
  afterEach(() => closeAllSockets());

  const owner = () => fx.owner.token;
  const member = () => fx.members[0]!.token;

  beforeEach(async () => {
    await resetDb(t.prisma);
    fx = await createWorkspaceWithMembers(t);
    boardId = (await apiCreateBoard(t, owner(), fx.workspace.id, { title: 'Roadmap' })).id;
    listId = (await apiCreateList(t, owner(), boardId, { title: 'To do' })).id;
    list2Id = (await apiCreateList(t, owner(), boardId, { title: 'Done' })).id;
    cardId = (await apiCreateCard(t, owner(), listId, { title: 'Card' })).id;
    // Creation rows (2 lists + 1 card) are written asynchronously; start every test from a quiet log.
    await waitForRows(3);
  });

  /** Waits until the board has at least `count` rows (the listener runs after the response). */
  async function waitForRows(count: number): Promise<void> {
    const total = await eventually(
      () => t.prisma.activity.count({ where: { boardId } }),
      (n) => n >= count,
    );
    expect(total).toBeGreaterThanOrEqual(count);
  }

  async function feed(path: string, token = owner(), query = ''): Promise<Paginated<ActivityDto>> {
    const res = await t.get(`${path}${query}`, { token }).expect(200);
    const page = res.body as Paginated<ActivityDto>;
    page.items.forEach((item) => activityDtoSchema.parse(item));
    return page;
  }
  const boardFeed = (query = '', token = owner()) =>
    feed(`/boards/${boardId}/activities`, token, query);
  const cardFeed = (id = cardId, query = '', token = owner()) =>
    feed(`/cards/${id}/activities`, token, query);
  const types = (page: Paginated<ActivityDto>) => page.items.map((item) => item.type);
  const baseline = () => t.prisma.activity.count({ where: { boardId } });

  describe('access', () => {
    it('answers 404 to a non-member on both feeds, identical to an unknown id', async () => {
      const board = expectError(
        await t.get(`/boards/${boardId}/activities`, { token: fx.outsider.token }),
        404,
        ErrorCode.NOT_FOUND,
      );
      const card = expectError(
        await t.get(`/cards/${cardId}/activities`, { token: fx.outsider.token }),
        404,
        ErrorCode.NOT_FOUND,
      );
      expect(board.error.message).toBe(
        expectError(
          await t.get(`/boards/${randomUUID()}/activities`, { token: fx.outsider.token }),
          404,
          ErrorCode.NOT_FOUND,
        ).error.message,
      );
      expect(card.error.message).toBe(
        expectError(
          await t.get(`/cards/${randomUUID()}/activities`, { token: fx.outsider.token }),
          404,
          ErrorCode.NOT_FOUND,
        ).error.message,
      );
      expect(card.error.code).toBe(ErrorCode.NOT_FOUND);
    });

    it('lets a plain MEMBER read both feeds and rejects anonymous callers', async () => {
      expect((await boardFeed('', member())).items.length).toBeGreaterThan(0);
      expect((await cardFeed(cardId, '', member())).items).toHaveLength(1);
      expectError(await t.get(`/boards/${boardId}/activities`), 401, ErrorCode.UNAUTHORIZED);
    });

    it('rejects a malformed cursor and limit with 400 VALIDATION_ERROR', async () => {
      expectError(
        await t.get(`/boards/${boardId}/activities?cursor=garbage`, { token: owner() }),
        400,
        ErrorCode.VALIDATION_ERROR,
      );
      expectError(
        await t.get(`/boards/${boardId}/activities?limit=0`, { token: owner() }),
        400,
        ErrorCode.VALIDATION_ERROR,
      );
    });
  });

  describe('card rows', () => {
    it('records CARD_CREATED with actor, board and list snapshot', async () => {
      const page = await cardFeed();
      expect(page.items).toHaveLength(1);
      expect(page.items[0]).toMatchObject({
        type: 'CARD_CREATED',
        boardId,
        cardId,
        actor: { id: fx.owner.id, name: 'Owner' },
        data: { cardTitle: 'Card', listId, listTitle: 'To do' },
      });
    });

    it('a cross-list move writes one CARD_MOVED row in both feeds', async () => {
      const before = await baseline();
      await t
        .post(`/cards/${cardId}/move`, { listId: list2Id, afterCardId: null }, { token: owner() })
        .expect(200);
      await waitForRows(before + 1);
      const rows = (await boardFeed()).items.filter((item) => item.type === 'CARD_MOVED');
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        cardId,
        data: {
          cardTitle: 'Card',
          fromListId: listId,
          fromListTitle: 'To do',
          toListId: list2Id,
          toListTitle: 'Done',
        },
      });
      const cardRows = (await cardFeed()).items.filter((item) => item.type === 'CARD_MOVED');
      expect(cardRows.map((row) => row.id)).toEqual([rows[0]!.id]);
    });

    it('a reorder inside the same list writes no row', async () => {
      const second = (await apiCreateCard(t, owner(), listId, { title: 'Second' })).id;
      const before = await eventually(baseline, (n) => n >= 4);
      await t
        .post(`/cards/${second}/move`, { listId, afterCardId: null }, { token: owner() })
        .expect(200);
      await settle(300);
      expect(await baseline()).toBe(before);
      expect(types(await boardFeed())).not.toContain('CARD_MOVED');
    });

    it('a PATCH with a rename and a due date writes two rows', async () => {
      const before = await baseline();
      const dueAt = '2027-01-15T09:00:00.000Z';
      await t
        .patch(`/cards/${cardId}`, { title: 'Renamed', dueAt }, { token: owner() })
        .expect(200);
      await waitForRows(before + 2);
      await settle(100);
      expect(await baseline()).toBe(before + 2);
      const items = (await cardFeed()).items;
      const renamed = items.find((item) => item.type === 'CARD_RENAMED');
      const due = items.find((item) => item.type === 'CARD_DUE_CHANGED');
      expect(renamed?.data).toEqual({ cardTitle: 'Renamed', from: 'Card', to: 'Renamed' });
      expect(due?.data).toEqual({ cardTitle: 'Renamed', from: null, to: dueAt });
    });

    it('a deleted card keeps its board rows with cardId null; the card feed answers 404', async () => {
      await t.patch(`/cards/${cardId}`, { title: 'Doomed' }, { token: owner() }).expect(200);
      await t.delete(`/cards/${cardId}`, { token: owner() }).expect(204);
      await eventually(
        async () => types(await boardFeed()),
        (list) => list.includes('CARD_DELETED') && list.includes('CARD_RENAMED'),
      );
      const items = (await boardFeed()).items;
      const cardTypes = items.filter((item) => item.type.startsWith('CARD_'));
      expect(cardTypes.map((item) => item.type)).toEqual(
        expect.arrayContaining(['CARD_CREATED', 'CARD_RENAMED', 'CARD_DELETED']),
      );
      expect(cardTypes.every((item) => item.cardId === null)).toBe(true);
      expect(items.find((item) => item.type === 'CARD_DELETED')?.data).toEqual({
        cardTitle: 'Doomed',
      });
      expectError(
        await t.get(`/cards/${cardId}/activities`, { token: owner() }),
        404,
        ErrorCode.NOT_FOUND,
      );
    });

    it('deleting a card right after updating it stores the rows (cardId null) without errors', async () => {
      const fresh = (await apiCreateCard(t, owner(), listId, { title: 'Fresh' })).id;
      // No waiting between the calls: the listeners of create/update may run after the delete, so
      // the insert can hit the foreign key (P2003) and must fall back to cardId null.
      await t.patch(`/cards/${fresh}`, { title: 'Fresh 2' }, { token: owner() }).expect(200);
      await t.delete(`/cards/${fresh}`, { token: owner() }).expect(204);
      const items = await eventually(
        async () => (await boardFeed('?limit=50')).items,
        (rows) => rows.some((row) => row.type === 'CARD_DELETED'),
      );
      expect(items.some((row) => row.type === 'CARD_DELETED')).toBe(true);
      expect(items.some((row) => row.type === 'CARD_RENAMED')).toBe(true);
      expect(
        items
          .filter((row) => String(row.data.cardTitle ?? '').startsWith('Fresh'))
          .every((row) => row.cardId === null),
      ).toBe(true);
    });
  });

  describe('list and board rows', () => {
    it('records LIST_CREATED, LIST_RENAMED, LIST_DELETED and BOARD_RENAMED', async () => {
      const before = await baseline();
      await t.patch(`/lists/${list2Id}`, { title: 'Shipped' }, { token: owner() }).expect(200);
      await t.delete(`/lists/${list2Id}`, { token: owner() }).expect(204);
      await t.patch(`/boards/${boardId}`, { title: 'Plan' }, { token: owner() }).expect(200);
      await waitForRows(before + 3);
      const items = (await boardFeed()).items;
      const byType = (type: string) => items.find((item) => item.type === type);
      expect(items.filter((item) => item.type === 'LIST_CREATED')).toHaveLength(2);
      expect(byType('LIST_RENAMED')).toMatchObject({
        cardId: null,
        data: { listId: list2Id, listTitle: 'Shipped', from: 'Done', to: 'Shipped' },
      });
      expect(byType('LIST_DELETED')).toMatchObject({
        cardId: null,
        data: { listId: list2Id, listTitle: 'Shipped', cardCount: 0 },
      });
      expect(byType('BOARD_RENAMED')).toMatchObject({
        cardId: null,
        data: { from: 'Roadmap', to: 'Plan' },
      });
    });
  });

  describe('paging', () => {
    it('serves 20 newest first, then the rest, with no duplicates', async () => {
      for (let i = 0; i < 24; i += 1) {
        await apiCreateCard(t, owner(), listId, { title: `Bulk ${i}` });
      }
      await waitForRows(3 + 24);
      const first = await boardFeed();
      expect(first.items).toHaveLength(20);
      expect(first.nextCursor).not.toBeNull();
      const second = await boardFeed(`?cursor=${encodeURIComponent(first.nextCursor!)}`);
      expect(second.items).toHaveLength(7);
      expect(second.nextCursor).toBeNull();
      const ids = [...first.items, ...second.items].map((item) => item.id);
      expect(new Set(ids).size).toBe(27);
      const stamps = [...first.items, ...second.items].map((item) => item.createdAt);
      expect(stamps).toEqual([...stamps].sort().reverse());
      expect(first.items[0]!.data).toMatchObject({ cardTitle: 'Bulk 23' });
    });

    it('is stable when many rows share the same createdAt (ordered by id)', async () => {
      const createdAt = new Date('2027-02-01T10:00:00.000Z');
      const ids = Array.from({ length: 25 }, () => randomUUID());
      await t.prisma.activity.createMany({
        data: ids.map((id) => ({
          id,
          workspaceId: fx.workspace.id,
          boardId,
          actorId: fx.owner.id,
          type: 'BOARD_RENAMED' as const,
          data: { from: 'a', to: 'b' },
          createdAt,
        })),
      });
      const collected: string[] = [];
      let cursor: string | null = null;
      do {
        const page: Paginated<ActivityDto> = await boardFeed(
          `?limit=7${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
        );
        collected.push(...page.items.map((item) => item.id));
        cursor = page.nextCursor;
      } while (cursor);
      expect(new Set(collected).size).toBe(collected.length);
      // The 25 identical-timestamp rows come first (newest instant) and are ordered by id DESC.
      expect(collected.slice(0, 25)).toEqual([...ids].sort().reverse());
      expect(collected).toHaveLength(3 + 25);
    });
  });

  describe('failed mutations', () => {
    it('write no activity row (422/404 move, 400 body, 403 role), only the sentinel does', async () => {
      const before = await baseline();
      expectError(
        await t.post(
          `/cards/${cardId}/move`,
          { listId: randomUUID(), afterCardId: null },
          { token: owner() },
        ),
        422,
        ErrorCode.LIST_BOARD_MISMATCH,
      );
      expectError(
        await t.post(
          `/cards/${randomUUID()}/move`,
          { listId, afterCardId: null },
          { token: owner() },
        ),
        404,
        ErrorCode.NOT_FOUND,
      );
      expectError(
        await t.patch(`/cards/${cardId}`, { title: '' }, { token: owner() }),
        400,
        ErrorCode.VALIDATION_ERROR,
      );
      expectError(
        await t.delete(`/lists/${listId}`, { token: member() }),
        403,
        ErrorCode.FORBIDDEN,
      );
      await t.patch(`/cards/${cardId}`, { title: 'Sentinel' }, { token: owner() }).expect(200);
      await waitForRows(before + 1);
      await settle();
      expect(await baseline()).toBe(before + 1);
      const latest = (await boardFeed()).items;
      expect(latest[0]).toMatchObject({ type: 'CARD_RENAMED', data: { to: 'Sentinel' } });
    });
  });

  describe('card links, comments and completion', () => {
    it('logs one row per change with the documented data keys', async () => {
      const label = await apiCreateLabel(t, owner(), boardId, { name: 'Bug', color: 'RED' });
      const bob = fx.members[0]!;
      const steps: Array<[string, () => Promise<unknown>, string[]]> = [
        [
          'CARD_ASSIGNEE_ADDED',
          () => t.put(`/cards/${cardId}/assignees/${bob.id}`, undefined, { token: owner() }),
          ['cardTitle', 'assigneeId', 'assigneeName'],
        ],
        [
          'CARD_ASSIGNEE_REMOVED',
          () => t.delete(`/cards/${cardId}/assignees/${bob.id}`, { token: owner() }),
          ['cardTitle', 'assigneeId', 'assigneeName'],
        ],
        [
          'CARD_LABEL_ADDED',
          () => t.put(`/cards/${cardId}/labels/${label.id}`, undefined, { token: owner() }),
          ['cardTitle', 'labelId', 'labelName', 'labelColor'],
        ],
        [
          'CARD_LABEL_REMOVED',
          () => t.delete(`/cards/${cardId}/labels/${label.id}`, { token: owner() }),
          ['cardTitle', 'labelId', 'labelName', 'labelColor'],
        ],
        [
          'COMMENT_ADDED',
          () => t.post(`/cards/${cardId}/comments`, { body: 'hello' }, { token: member() }),
          ['cardTitle', 'commentId'],
        ],
        [
          'CARD_COMPLETED',
          () => t.patch(`/cards/${cardId}`, { completed: true }, { token: owner() }),
          ['cardTitle'],
        ],
        [
          'CARD_REOPENED',
          () => t.patch(`/cards/${cardId}`, { completed: false }, { token: owner() }),
          ['cardTitle'],
        ],
      ];
      // ATTACHMENT_ADDED is not covered here: uploads need the Cloudinary fake and live in
      // attachments.e2e-spec.ts; the builder itself is unit-tested in activity-builders.spec.ts.
      for (const [type, run, keys] of steps) {
        const before = await baseline();
        const res = (await run()) as { status: number };
        expect([200, 201, 204]).toContain(res.status);
        await waitForRows(before + 1);
        const row = (await boardFeed()).items[0]!;
        expect(row.type).toBe(type);
        expect(row.cardId).toBe(cardId);
        expect(Object.keys(row.data as object).sort()).toEqual([...keys].sort());
      }
    });
  });

  describe('realtime', () => {
    it('sends activity:created { activity } to the board room only', async () => {
      const inRoom = await connectSocket(url, member());
      const outsider = await connectSocket(url, fx.outsider.token);
      expect(await joinBoard(inRoom, boardId)).toEqual({ ok: true });
      expect(await joinBoard(outsider, boardId)).toMatchObject({
        ok: false,
        error: { code: ErrorCode.NOT_FOUND },
      }); // refused: never enters the room
      const mutationId = randomUUID();
      await t
        .patch(
          `/cards/${cardId}`,
          { title: 'Live' },
          { token: owner(), headers: { [MUTATION_HEADER]: mutationId } },
        )
        .expect(200);
      const envelope = await waitForEvent<{ activity: ActivityDto }>(inRoom, 'activity:created');
      expect(envelope.boardId).toBe(boardId);
      expect(envelope.clientMutationId).toBe(mutationId);
      expect(envelope.data.activity).toMatchObject({
        type: 'CARD_RENAMED',
        boardId,
        cardId,
        actor: { id: fx.owner.id },
        data: { from: 'Card', to: 'Live' },
      });
      const persisted = (await cardFeed()).items.find((item) => item.type === 'CARD_RENAMED');
      expect(envelope.data.activity.id).toBe(persisted?.id);
      await expectNoEvent(outsider, 150, 'activity:created');
    });
  });

  describe('record() foreign-key fallbacks (pins the adapter-pg P2003 error shape)', () => {
    const eventFor = (actorId: string | null): BaseDomainEvent => ({
      eventId: randomUUID(),
      actorId,
      clientMutationId: null,
      workspaceId: fx.workspace.id,
      boardId,
      occurredAt: new Date().toISOString(),
    });
    const renamed = (id: string | null) =>
      ({
        type: 'CARD_RENAMED',
        cardId: id,
        data: { cardTitle: 'Card', from: 'a', to: 'b' },
      }) as const;
    const stored = (id: string) => t.prisma.activity.findUnique({ where: { id } });

    it('stores the row with actorId null when the actor no longer exists', async () => {
      const [row] = await t.app
        .get(ActivitiesService)
        .record(eventFor(randomUUID()), boardId, [renamed(cardId)]);
      expect(row).toBeDefined();
      expect(await stored(row!.id)).toMatchObject({ actorId: null, cardId, boardId });
    });

    it('stores the row with cardId null when the card no longer exists', async () => {
      const [row] = await t.app
        .get(ActivitiesService)
        .record(eventFor(fx.owner.id), boardId, [renamed(randomUUID())]);
      expect(row).toBeDefined();
      expect(await stored(row!.id)).toMatchObject({ cardId: null, actorId: fx.owner.id });
    });

    it('drops both references when both are gone', async () => {
      const [row] = await t.app
        .get(ActivitiesService)
        .record(eventFor(randomUUID()), boardId, [renamed(randomUUID())]);
      expect(await stored(row!.id)).toMatchObject({ cardId: null, actorId: null });
    });

    it('stores nothing and does not throw when the board no longer exists', async () => {
      const before = await t.prisma.activity.count();
      await expect(
        t.app.get(ActivitiesService).record(eventFor(fx.owner.id), randomUUID(), [renamed(cardId)]),
      ).resolves.toEqual([]);
      expect(await t.prisma.activity.count()).toBe(before);
    });
  });
});
