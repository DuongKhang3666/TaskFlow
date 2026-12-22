import { randomUUID } from 'node:crypto';
import {
  cardDetailDtoSchema,
  type ChecklistItemDto,
  checklistItemDtoSchema,
  comparePositions,
  ErrorCode,
  LIMITS,
} from '@taskflow/shared';
import {
  apiCreateBoard,
  apiCreateCard,
  apiCreateList,
  apiGetBoard,
  createTestApp,
  createWorkspaceWithMembers,
  type EventSpy,
  expectError,
  resetDb,
  spyOnDomainEvents,
  type TestApp,
  type WorkspaceFixture,
} from './helpers';

/** US-CARD-06; routes of spec 8.6. */
describe('checklist (e2e)', () => {
  let t: TestApp;
  let events: EventSpy;
  let fx: WorkspaceFixture;
  let boardId: string;
  let cardId: string;

  beforeAll(async () => {
    t = await createTestApp();
    events = spyOnDomainEvents(t);
  });
  afterAll(async () => {
    events.restore();
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.prisma);
    fx = await createWorkspaceWithMembers(t, { members: 1 });
    boardId = (await apiCreateBoard(t, fx.owner.token, fx.workspace.id)).id;
    const listId = (await apiCreateList(t, fx.owner.token, boardId)).id;
    cardId = (await apiCreateCard(t, fx.owner.token, listId)).id;
    events.clear();
  });

  const member = () => fx.members[0]!.token;
  const outsider = () => fx.outsider.token;

  async function add(title: string, id?: string): Promise<ChecklistItemDto> {
    const res = await t
      .post(`/cards/${cardId}/checklist`, { title, ...(id ? { id } : {}) }, { token: member() })
      .expect(201);
    return checklistItemDtoSchema.parse(res.body);
  }

  async function addThree(): Promise<[ChecklistItemDto, ChecklistItemDto, ChecklistItemDto]> {
    const items: [ChecklistItemDto, ChecklistItemDto, ChecklistItemDto] = [
      await add('A'),
      await add('B'),
      await add('C'),
    ];
    events.clear();
    return items;
  }

  async function card() {
    const res = await t.get(`/cards/${cardId}`, { token: member() }).expect(200);
    return cardDetailDtoSchema.parse(res.body);
  }

  const titles = async () => (await card()).checklist.map((item) => item.title);

  function lastSnapshot(): { cardId: string; boardId: string; items: ChecklistItemDto[] } {
    const payloads = events.payloads('checklist.changed');
    return payloads[payloads.length - 1] as {
      cardId: string;
      boardId: string;
      items: ChecklistItemDto[];
    };
  }

  /** Fills the card up to `count` items straight in the database. */
  async function seedItems(count: number): Promise<void> {
    await t.prisma.checklistItem.createMany({
      data: Array.from({ length: count }, (_v, i) => ({
        cardId,
        title: `seed ${i}`,
        position: `a${String(i).padStart(3, '0')}1`,
      })),
    });
  }

  describe('POST /cards/:cardId/checklist', () => {
    it('appends trimmed items in order and reports the whole checklist', async () => {
      const first = await add('  First  ');
      const second = await add('Second');

      expect(first).toMatchObject({ cardId, title: 'First', done: false });
      expect(comparePositions(second.position, first.position)).toBeGreaterThan(0);
      expect(events.names()).toEqual(['checklist.changed', 'checklist.changed']);
      expect(lastSnapshot()).toMatchObject({ cardId, boardId });
      expect(lastSnapshot().items).toEqual([first, second]);
      expect((await card()).checklist).toEqual([first, second]);
    });

    it('uses the client id and answers 409 ID_ALREADY_EXISTS for a duplicate', async () => {
      const id = randomUUID();
      expect((await add('one', id)).id).toBe(id);
      events.clear();
      expectError(
        await t.post(`/cards/${cardId}/checklist`, { id, title: 'two' }, { token: member() }),
        409,
        ErrorCode.ID_ALREADY_EXISTS,
      );
      expect(events.names()).toEqual([]);
      expect(await titles()).toEqual(['one']);
    });

    it.each([
      ['a missing title', {}],
      ['a blank title', { title: '   ' }],
      ['a title of 201 characters', { title: 'x'.repeat(201) }],
      ['a non-uuid id', { id: 'nope', title: 'x' }],
    ])('answers 400 VALIDATION_ERROR for %s', async (_label, body) => {
      expectError(
        await t.post(`/cards/${cardId}/checklist`, body, { token: member() }),
        400,
        ErrorCode.VALIDATION_ERROR,
      );
      expect(await t.prisma.checklistItem.count()).toBe(0);
    });

    it('answers 404 to a non-member and for an unknown card', async () => {
      for (const [path, token] of [
        [`/cards/${cardId}/checklist`, outsider()],
        [`/cards/${randomUUID()}/checklist`, member()],
      ] as const) {
        expectError(await t.post(path, { title: 'x' }, { token }), 404, ErrorCode.NOT_FOUND);
      }
      expect(await t.prisma.checklistItem.count()).toBe(0);
    });

    it('answers 409 CHECKLIST_FULL after 100 items', async () => {
      await seedItems(LIMITS.checklistItems - 1);
      await add('the hundredth');
      events.clear();
      expectError(
        await t.post(`/cards/${cardId}/checklist`, { title: 'x' }, { token: member() }),
        409,
        ErrorCode.CHECKLIST_FULL,
      );
      expect(await t.prisma.checklistItem.count()).toBe(LIMITS.checklistItems);
      expect(events.names()).toEqual([]);
    });

    it('holds the limit and keeps distinct positions under concurrent creates', async () => {
      await seedItems(LIMITS.checklistItems - 3);
      const responses = await Promise.all(
        Array.from({ length: 8 }, (_v, i) =>
          t.post(`/cards/${cardId}/checklist`, { title: `race ${i}` }, { token: member() }),
        ),
      );

      const statuses = responses.map((res) => res.status).sort();
      expect(statuses).toEqual([201, 201, 201, 409, 409, 409, 409, 409]);
      for (const res of responses.filter((r) => r.status === 409)) {
        expectError(res, 409, ErrorCode.CHECKLIST_FULL);
      }
      const rows = await t.prisma.checklistItem.findMany({ where: { cardId } });
      expect(rows).toHaveLength(LIMITS.checklistItems);
      expect(new Set(rows.map((row) => row.position)).size).toBe(LIMITS.checklistItems);
      // Every snapshot is a committed state: each one is one item longer than the previous.
      const sizes = events
        .payloads('checklist.changed')
        .map((payload) => (payload as { items: unknown[] }).items.length)
        .sort((a, b) => a - b);
      expect(sizes).toEqual([98, 99, 100]);
    });
  });

  describe('PATCH /checklist-items/:itemId', () => {
    it('renames and ticks an item without touching the updatedAt of the card', async () => {
      const [a, b, c] = await addThree();
      const before = (await card()).updatedAt;

      const res = await t
        .patch(`/checklist-items/${b.id}`, { title: 'B2', done: true }, { token: member() })
        .expect(200);
      expect(checklistItemDtoSchema.parse(res.body)).toMatchObject({
        id: b.id,
        title: 'B2',
        done: true,
        position: b.position,
      });
      expect(events.names()).toEqual(['checklist.changed']);
      expect(lastSnapshot().items.map((item) => [item.id, item.done])).toEqual([
        [a.id, false],
        [b.id, true],
        [c.id, false],
      ]);

      const detail = await card();
      expect(detail).toMatchObject({ checklistTotal: 3, checklistDone: 1, updatedAt: before });
      const board = await apiGetBoard(t, member(), boardId);
      expect(board.cards[0]).toMatchObject({ checklistTotal: 3, checklistDone: 1 });
      const search = await t
        .get(`/workspaces/${fx.workspace.id}/search/cards?q=card`, { token: member() })
        .expect(200);
      expect((search.body as { items: { card: object }[] }).items[0]!.card).toMatchObject({
        checklistTotal: 3,
        checklistDone: 1,
      });
      expect(await t.prisma.activity.count({ where: { cardId, type: 'CARD_RENAMED' } })).toBe(0);
    });

    it('is a 200 no-op without event for an empty body or the same values', async () => {
      const [a] = await addThree();
      await t.patch(`/checklist-items/${a.id}`, {}, { token: member() }).expect(200);
      await t
        .patch(`/checklist-items/${a.id}`, { title: 'A', done: false }, { token: member() })
        .expect(200);
      expect(events.names()).toEqual([]);
    });

    it('answers 400 for an invalid body, 404 to outsiders and for unknown ids', async () => {
      const [a] = await addThree();
      for (const body of [{ title: '' }, { done: 'yes' }]) {
        expectError(
          await t.patch(`/checklist-items/${a.id}`, body, { token: member() }),
          400,
          ErrorCode.VALIDATION_ERROR,
        );
      }
      expectError(
        await t.patch(`/checklist-items/${a.id}`, { done: true }, { token: outsider() }),
        404,
        ErrorCode.NOT_FOUND,
      );
      expectError(
        await t.patch(`/checklist-items/${randomUUID()}`, { done: true }, { token: member() }),
        404,
        ErrorCode.NOT_FOUND,
      );
      expect(events.names()).toEqual([]);
    });

    it('accepts an upper-case item id', async () => {
      const [a] = await addThree();
      await t
        .patch(`/checklist-items/${a.id.toUpperCase()}`, { done: true }, { token: member() })
        .expect(200);
      expect((await card()).checklistDone).toBe(1);
    });
  });

  describe('POST /checklist-items/:itemId/move', () => {
    const move = (itemId: string, afterItemId: string | null) =>
      t.post(`/checklist-items/${itemId}/move`, { afterItemId }, { token: member() });

    it('moves to the top, into the middle and to the end', async () => {
      const [a, b, c] = await addThree();

      await move(c.id, null).expect(200);
      expect(await titles()).toEqual(['C', 'A', 'B']);
      await move(c.id, a.id).expect(200);
      expect(await titles()).toEqual(['A', 'C', 'B']);
      await move(a.id, b.id).expect(200);
      expect(await titles()).toEqual(['C', 'B', 'A']);
      expect(events.names()).toEqual(Array(3).fill('checklist.changed'));
      expect(lastSnapshot().items.map((item) => item.title)).toEqual(['C', 'B', 'A']);
    });

    it('is a 200 no-op when the item is already there', async () => {
      const [a, b] = await addThree();
      await move(a.id, null).expect(200);
      const res = await move(b.id, a.id).expect(200);
      expect(res.body).toEqual(b);
      expect(events.names()).toEqual([]);
    });

    it('answers 409 POSITION_CONFLICT for itself or an item of another card', async () => {
      const [a] = await addThree();
      const listId = (await apiCreateList(t, fx.owner.token, boardId)).id;
      const otherCard = (await apiCreateCard(t, fx.owner.token, listId)).id;
      const foreign = await t.prisma.checklistItem.create({
        data: { cardId: otherCard, title: 'x', position: 'a0' },
      });
      events.clear();
      for (const afterItemId of [a.id, foreign.id, randomUUID()]) {
        expectError(await move(a.id, afterItemId), 409, ErrorCode.POSITION_CONFLICT);
      }
      expect(await titles()).toEqual(['A', 'B', 'C']);
      expect(events.names()).toEqual([]);
    });
  });

  describe('DELETE /checklist-items/:itemId', () => {
    it('deletes once (then 404) and reports the remaining items', async () => {
      const [a, b, c] = await addThree();
      await t.delete(`/checklist-items/${b.id}`, { token: member() }).expect(204);
      expect(lastSnapshot().items.map((item) => item.id)).toEqual([a.id, c.id]);
      expectError(
        await t.delete(`/checklist-items/${b.id}`, { token: member() }),
        404,
        ErrorCode.NOT_FOUND,
      );
      expect(await titles()).toEqual(['A', 'C']);
    });

    it('goes away with its card', async () => {
      await addThree();
      await t.delete(`/cards/${cardId}`, { token: fx.owner.token }).expect(204);
      expect(await t.prisma.checklistItem.count()).toBe(0);
    });
  });
});
