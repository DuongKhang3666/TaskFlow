import { randomUUID } from 'node:crypto';
import {
  type CardSummaryDto,
  cardDetailDtoSchema,
  cardSummaryDtoSchema,
  compareByPosition,
  ErrorCode,
} from '@taskflow/shared';
import {
  addMember,
  apiCreateBoard,
  apiCreateCard,
  apiCreateList,
  apiGetBoard,
  createActor,
  createTestApp,
  createWorkspaceWithMembers,
  type EventSpy,
  expectError,
  resetDb,
  spyOnDomainEvents,
  type TestApp,
  type WorkspaceFixture,
} from './helpers';

/** Deterministic PRNG (mulberry32) so a failing "random" run can be replayed. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** US-BOARD-03 (create), US-BOARD-04 (move), US-BOARD-05 (delete); routes of spec 8.6. */
describe('cards (e2e)', () => {
  let t: TestApp;
  let events: EventSpy;
  let fx: WorkspaceFixture;
  let boardId: string;
  let listA: string;
  let listB: string;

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
    fx = await createWorkspaceWithMembers(t);
    boardId = (await apiCreateBoard(t, fx.owner.token, fx.workspace.id)).id;
    listA = (await apiCreateList(t, fx.owner.token, boardId, { title: 'A' })).id;
    listB = (await apiCreateList(t, fx.owner.token, boardId, { title: 'B' })).id;
    events.clear();
  });

  const owner = () => fx.owner.token;
  const admin = () => fx.admins[0]!.token;
  const member = () => fx.members[0]!.token;

  /** Card ids of one list, in the order the client shows them (board detail, sorted per list). */
  async function order(listId: string): Promise<string[]> {
    const detail = await apiGetBoard(t, owner(), boardId);
    return detail.cards
      .filter((card) => card.listId === listId)
      .sort(compareByPosition)
      .map((card) => card.id);
  }

  async function titlesOf(listId: string): Promise<string[]> {
    const ids = await order(listId);
    const rows = await t.prisma.card.findMany({ where: { id: { in: ids } } });
    return ids.map((id) => rows.find((row) => row.id === id)!.title);
  }

  async function makeCards(listId: string, titles: string[]): Promise<CardSummaryDto[]> {
    const cards: CardSummaryDto[] = [];
    for (const title of titles) {
      cards.push(await apiCreateCard(t, owner(), listId, { title }));
    }
    return cards;
  }

  describe('POST /lists/:listId/cards (US-BOARD-03)', () => {
    it('appends the card at the end of the list with the creator and empty counters', async () => {
      const first = await apiCreateCard(t, owner(), listA, { title: 'First' });
      const second = await apiCreateCard(t, member(), listA, { title: '  Second  ' });
      expect(first.position < second.position).toBe(true);
      expect(second).toMatchObject({
        title: 'Second',
        listId: listA,
        boardId,
        createdById: fx.members[0]!.id,
        assigneeIds: [],
        labelIds: [],
        commentCount: 0,
        attachmentCount: 0,
        checklistTotal: 0,
        checklistDone: 0,
        hasDescription: false,
        dueAt: null,
        completedAt: null,
      });
      expect(await titlesOf(listA)).toEqual(['First', 'Second']);
      expect(events.names()).toEqual(['card.created', 'card.created']);
    });

    it('keeps the position sequences of different lists independent', async () => {
      const inA = await apiCreateCard(t, owner(), listA);
      const inB = await apiCreateCard(t, owner(), listB);
      expect(inA.position).toBe(inB.position);
    });

    it('uses the client-generated id (optimistic UI)', async () => {
      const id = randomUUID();
      const card = await apiCreateCard(t, owner(), listA, { id, title: 'Optimistic' });
      expect(card.id).toBe(id);
    });

    it('answers 409 ID_ALREADY_EXISTS for a duplicate id, creates nothing and emits nothing', async () => {
      const existing = await apiCreateCard(t, owner(), listA, { title: 'Existing' });
      events.clear();
      const res = await t.post(
        `/lists/${listB}/cards`,
        { id: existing.id, title: 'Duplicate' },
        { token: owner() },
      );
      expectError(res, 409, ErrorCode.ID_ALREADY_EXISTS);
      expect(await t.prisma.card.count()).toBe(1);
      expect(events.names()).toEqual([]);
    });

    it.each([
      ['an empty title', { title: '  ' }],
      ['a title of 201 characters', { title: 'x'.repeat(201) }],
      ['a malformed id', { id: '123', title: 'Ok' }],
    ])('answers 400 VALIDATION_ERROR for %s', async (_label, body) => {
      expectError(
        await t.post(`/lists/${listA}/cards`, body, { token: owner() }),
        400,
        ErrorCode.VALIDATION_ERROR,
      );
    });

    it('accepts a title of exactly 200 characters', async () => {
      const card = await apiCreateCard(t, owner(), listA, { title: 'x'.repeat(200) });
      expect(card.title).toHaveLength(200);
    });

    it('answers 404 for an unknown list', async () => {
      expectError(
        await t.post(`/lists/${randomUUID()}/cards`, { title: 'x' }, { token: owner() }),
        404,
        ErrorCode.NOT_FOUND,
      );
    });
  });

  describe('GET /cards/:cardId', () => {
    it('returns the detail DTO with description and attachments for any member', async () => {
      const card = await apiCreateCard(t, owner(), listA, { title: 'Detail' });
      await t.prisma.card.update({ where: { id: card.id }, data: { description: 'Some text' } });
      await t.prisma.attachment.create({
        data: {
          cardId: card.id,
          uploadedById: fx.owner.id,
          publicId: 'taskflow/test/abc',
          resourceType: 'image',
          url: 'https://res.example.test/abc.png',
          fileName: 'abc.png',
          mimeType: 'image/png',
          sizeBytes: 1234,
        },
      });
      for (const token of [owner(), admin(), member()]) {
        const res = await t.get(`/cards/${card.id}`, { token }).expect(200);
        const dto = cardDetailDtoSchema.parse(res.body);
        expect(dto).toMatchObject({
          id: card.id,
          description: 'Some text',
          hasDescription: true,
          attachmentCount: 1,
          checklistTotal: 0,
          checklistDone: 0,
        });
        expect(dto.attachments).toHaveLength(1);
        expect(dto.attachments[0]).toMatchObject({ fileName: 'abc.png', cardId: card.id });
      }
    });

    it('answers 404 for an unknown card', async () => {
      expectError(
        await t.get(`/cards/${randomUUID()}`, { token: owner() }),
        404,
        ErrorCode.NOT_FOUND,
      );
    });
  });

  describe('PATCH /cards/:cardId', () => {
    let cardId: string;
    beforeEach(async () => {
      cardId = (await apiCreateCard(t, owner(), listA, { title: 'Original' })).id;
      events.clear();
    });

    const patch = (body: object, token = member()) => t.patch(`/cards/${cardId}`, body, { token });
    const row = () => t.prisma.card.findUniqueOrThrow({ where: { id: cardId } });

    it('updates title and description, emitting one card.updated with the changes', async () => {
      const res = await patch({ title: ' Renamed ', description: 'Body' }).expect(200);
      expect(cardDetailDtoSchema.parse(res.body)).toMatchObject({
        title: 'Renamed',
        description: 'Body',
        hasDescription: true,
      });
      expect(events.names()).toEqual(['card.updated']);
      const payload = events.payloads('card.updated')[0] as {
        changes: { field: string; from: unknown; to: unknown }[];
      };
      expect(payload.changes).toEqual([
        { field: 'title', from: 'Original', to: 'Renamed' },
        { field: 'description', from: null, to: 'Body' },
      ]);
    });

    it.each([null, '', '   '])('clears the description with %j', async (value) => {
      await patch({ description: 'Body' }).expect(200);
      const res = await patch({ description: value }).expect(200);
      expect(res.body.description).toBeNull();
      expect(res.body.hasDescription).toBe(false);
    });

    it('sets and clears dueAt (stored as an instant)', async () => {
      const due = '2030-05-01T10:30:00.000Z';
      const set = await patch({ dueAt: due }).expect(200);
      expect(set.body.dueAt).toBe(due);
      expect((await row()).dueAt?.toISOString()).toBe(due);
      const cleared = await patch({ dueAt: null }).expect(200);
      expect(cleared.body.dueAt).toBeNull();
    });

    it('accepts an offset in dueAt and normalises it to UTC', async () => {
      const res = await patch({ dueAt: '2030-05-01T17:30:00+07:00' }).expect(200);
      expect(res.body.dueAt).toBe('2030-05-01T10:30:00.000Z');
    });

    it.each([
      ['a date without time', { dueAt: '2030-05-01' }],
      ['garbage', { dueAt: 'tomorrow' }],
      ['a non-boolean completed', { completed: 'yes' }],
      ['a title over 200 characters', { title: 'x'.repeat(201) }],
      ['an empty title', { title: '' }],
      ['a description over 10000 characters', { description: 'x'.repeat(10_001) }],
    ])('answers 400 VALIDATION_ERROR for %s', async (_label, body) => {
      expectError(await patch(body), 400, ErrorCode.VALIDATION_ERROR);
      expect(events.names()).toEqual([]);
    });

    it('sets completedAt once: repeating completed=true keeps the first timestamp', async () => {
      const first = await patch({ completed: true }).expect(200);
      const firstAt = (await row()).completedAt;
      expect(firstAt).not.toBeNull();
      expect(first.body.completedAt).toBe(firstAt!.toISOString());
      events.clear();

      await new Promise((resolve) => setTimeout(resolve, 15));
      await patch({ completed: true }).expect(200);
      await patch({ title: 'Renamed while completed' }).expect(200);
      expect((await row()).completedAt).toEqual(firstAt);
      expect(events.names()).toEqual(['card.updated']); // only the rename
    });

    it('clears completedAt with completed=false and sets a new one when completed again', async () => {
      await patch({ completed: true }).expect(200);
      const first = (await row()).completedAt!;
      const undone = await patch({ completed: false }).expect(200);
      expect(undone.body.completedAt).toBeNull();
      expect((await row()).completedAt).toBeNull();
      await new Promise((resolve) => setTimeout(resolve, 15));
      await patch({ completed: true }).expect(200);
      expect((await row()).completedAt!.getTime()).toBeGreaterThan(first.getTime());
    });

    it('resets dueReminderSentAt when dueAt changes, but not when it stays the same', async () => {
      const due = '2030-06-01T08:00:00.000Z';
      await patch({ dueAt: due }).expect(200);
      await t.prisma.card.update({
        where: { id: cardId },
        data: { dueReminderSentAt: new Date('2030-05-31T08:00:00.000Z') },
      });

      await patch({ dueAt: due, title: 'Same due date' }).expect(200);
      expect((await row()).dueReminderSentAt).not.toBeNull();

      await patch({ dueAt: '2030-06-02T08:00:00.000Z' }).expect(200);
      expect((await row()).dueReminderSentAt).toBeNull();

      await t.prisma.card.update({
        where: { id: cardId },
        data: { dueReminderSentAt: new Date() },
      });
      await patch({ dueAt: null }).expect(200);
      expect((await row()).dueReminderSentAt).toBeNull();
    });

    it('writes nothing and emits nothing when no field really changes', async () => {
      await patch({ title: 'Stable', dueAt: '2030-06-01T08:00:00.000Z' }).expect(200);
      const before = await row();
      events.clear();
      await patch({ title: 'Stable', dueAt: '2030-06-01T08:00:00Z', completed: false }).expect(200);
      await patch({}).expect(200);
      const after = await row();
      expect(after.updatedAt).toEqual(before.updatedAt);
      expect(events.names()).toEqual([]);
    });

    it('answers 404 for an unknown card', async () => {
      expectError(
        await t.patch(`/cards/${randomUUID()}`, { title: 'x' }, { token: member() }),
        404,
        ErrorCode.NOT_FOUND,
      );
    });
  });

  describe('DELETE /cards/:cardId (US-BOARD-05)', () => {
    it.each([
      ['OWNER', owner],
      ['ADMIN', admin],
    ])('%s deletes a card created by someone else, cascading its child rows', async (_r, token) => {
      const card = await apiCreateCard(t, member(), listA, { title: 'Member card' });
      const label = await t.prisma.label.create({ data: { boardId, name: 'L', color: 'GREEN' } });
      await t.prisma.cardLabel.create({ data: { cardId: card.id, labelId: label.id } });
      await t.prisma.cardAssignee.create({ data: { cardId: card.id, userId: fx.owner.id } });
      await t.prisma.comment.create({
        data: { cardId: card.id, authorId: fx.owner.id, body: 'c' },
      });
      events.clear();

      await t.delete(`/cards/${card.id}`, { token: token() }).expect(204);

      expect(
        await Promise.all([
          t.prisma.card.count(),
          t.prisma.cardLabel.count(),
          t.prisma.cardAssignee.count(),
          t.prisma.comment.count(),
          t.prisma.label.count(),
        ]),
      ).toEqual([0, 0, 0, 0, 1]);
      expect(events.names()).toEqual(['card.deleted']);
    });

    it('lets a MEMBER delete the card they created', async () => {
      const card = await apiCreateCard(t, member(), listA);
      await t.delete(`/cards/${card.id}`, { token: member() }).expect(204);
      expect(await t.prisma.card.count()).toBe(0);
    });

    it('answers 403 FORBIDDEN to a MEMBER for a card created by another user', async () => {
      const card = await apiCreateCard(t, owner(), listA);
      events.clear();
      expectError(
        await t.delete(`/cards/${card.id}`, { token: member() }),
        403,
        ErrorCode.FORBIDDEN,
      );
      expect(await t.prisma.card.count()).toBe(1);
      expect(events.names()).toEqual([]);
    });

    it('answers 403 to a MEMBER when the card creator no longer exists (createdById null)', async () => {
      const creator = await createActor(t);
      await addMember(t.prisma, fx.workspace.id, creator.id, 'MEMBER');
      const card = await apiCreateCard(t, creator.token, listA);
      await t.prisma.user.delete({ where: { id: creator.id } });
      const stored = await t.prisma.card.findUniqueOrThrow({ where: { id: card.id } });
      expect(stored.createdById).toBeNull();
      expectError(
        await t.delete(`/cards/${card.id}`, { token: member() }),
        403,
        ErrorCode.FORBIDDEN,
      );
      await t.delete(`/cards/${card.id}`, { token: admin() }).expect(204);
    });

    it('answers 404 the second time', async () => {
      const card = await apiCreateCard(t, owner(), listA);
      await t.delete(`/cards/${card.id}`, { token: owner() }).expect(204);
      expectError(
        await t.delete(`/cards/${card.id}`, { token: owner() }),
        404,
        ErrorCode.NOT_FOUND,
      );
    });
  });

  describe('POST /cards/:cardId/move (US-BOARD-04, spec 5.5)', () => {
    const move = (cardId: string, body: object, token = member()) =>
      t.post(`/cards/${cardId}/move`, body, { token });

    describe('inside one list', () => {
      let c: CardSummaryDto[];
      beforeEach(async () => {
        c = await makeCards(listA, ['c0', 'c1', 'c2', 'c3']);
        events.clear();
      });

      it('moves to the top with afterCardId = null (AC2)', async () => {
        const res = await move(c[2]!.id, { listId: listA, afterCardId: null }).expect(200);
        expect(cardSummaryDtoSchema.parse(res.body).id).toBe(c[2]!.id);
        expect(await titlesOf(listA)).toEqual(['c2', 'c0', 'c1', 'c3']);
      });

      it('moves between two cards (AC1)', async () => {
        await move(c[3]!.id, { listId: listA, afterCardId: c[0]!.id }).expect(200);
        expect(await titlesOf(listA)).toEqual(['c0', 'c3', 'c1', 'c2']);
      });

      it('moves to the end', async () => {
        await move(c[0]!.id, { listId: listA, afterCardId: c[3]!.id }).expect(200);
        expect(await titlesOf(listA)).toEqual(['c1', 'c2', 'c3', 'c0']);
      });

      it('changes the position of the moved card only (AC3)', async () => {
        const before = await t.prisma.card.findMany({ orderBy: { title: 'asc' } });
        await move(c[3]!.id, { listId: listA, afterCardId: c[0]!.id }).expect(200);
        const after = await t.prisma.card.findMany({ orderBy: { title: 'asc' } });
        for (const [index, card] of after.entries()) {
          const old = before[index]!;
          if (card.id === c[3]!.id) {
            expect(card.position).not.toBe(old.position);
          } else {
            expect(card).toEqual(old);
          }
        }
        expect(events.names()).toEqual(['card.moved']);
      });

      it('is a 200 no-op without event when the card is already there', async () => {
        const before = await t.prisma.card.findMany({ orderBy: { title: 'asc' } });
        await move(c[1]!.id, { listId: listA, afterCardId: c[0]!.id }).expect(200);
        await move(c[0]!.id, { listId: listA, afterCardId: null }).expect(200);
        expect(await t.prisma.card.findMany({ orderBy: { title: 'asc' } })).toEqual(before);
        expect(events.names()).toEqual([]);
      });

      it('answers 409 POSITION_CONFLICT when dropped after itself', async () => {
        const res = await move(c[1]!.id, { listId: listA, afterCardId: c[1]!.id });
        expectError(res, 409, ErrorCode.POSITION_CONFLICT);
        expect(events.names()).toEqual([]);
      });
    });

    describe('across lists', () => {
      it('moves into another list, between two cards, and reports the origin list', async () => {
        await makeCards(listA, ['a0']);
        const [a1] = await makeCards(listA, ['a1']);
        const [b0] = await makeCards(listB, ['b0', 'b1']);
        events.clear();

        const res = await move(a1!.id, { listId: listB, afterCardId: b0!.id }).expect(200);
        expect(cardSummaryDtoSchema.parse(res.body)).toMatchObject({
          id: a1!.id,
          listId: listB,
          boardId,
        });
        expect(await titlesOf(listA)).toEqual(['a0']);
        expect(await titlesOf(listB)).toEqual(['b0', 'a1', 'b1']);
        expect(events.names()).toEqual(['card.moved']);
        expect(events.payloads('card.moved')[0]).toMatchObject({
          fromListId: listA,
          fromList: { title: 'A' },
          toList: { title: 'B' },
        });
      });

      it('moves into an empty list (afterCardId = null)', async () => {
        const [only] = await makeCards(listA, ['only']);
        await move(only!.id, { listId: listB, afterCardId: null }).expect(200);
        expect(await titlesOf(listA)).toEqual([]);
        expect(await titlesOf(listB)).toEqual(['only']);
      });

      it('moves to the top of a populated list', async () => {
        const [a0] = await makeCards(listA, ['a0']);
        await makeCards(listB, ['b0', 'b1']);
        await move(a0!.id, { listId: listB, afterCardId: null }).expect(200);
        expect(await titlesOf(listB)).toEqual(['a0', 'b0', 'b1']);
      });

      it('answers 409 POSITION_CONFLICT when afterCardId is not in the target list (AC4)', async () => {
        const [a0, a1] = await makeCards(listA, ['a0', 'a1']);
        await makeCards(listB, ['b0']);
        events.clear();
        // a0 is still in A, so it cannot be the anchor inside B.
        expectError(
          await move(a1!.id, { listId: listB, afterCardId: a0!.id }),
          409,
          ErrorCode.POSITION_CONFLICT,
        );
        expectError(
          await move(a1!.id, { listId: listB, afterCardId: randomUUID() }),
          409,
          ErrorCode.POSITION_CONFLICT,
        );
        expect(await titlesOf(listA)).toEqual(['a0', 'a1']);
        expect(events.names()).toEqual([]);
      });

      it('answers 409 POSITION_CONFLICT when the anchor card was deleted meanwhile', async () => {
        const [a0] = await makeCards(listA, ['a0']);
        const [b0] = await makeCards(listB, ['b0']);
        await t.delete(`/cards/${b0!.id}`, { token: owner() }).expect(204);
        expectError(
          await move(a0!.id, { listId: listB, afterCardId: b0!.id }),
          409,
          ErrorCode.POSITION_CONFLICT,
        );
      });

      it('answers 422 LIST_BOARD_MISMATCH for a list of another board (AC5)', async () => {
        const [a0] = await makeCards(listA, ['a0']);
        const other = await apiCreateBoard(t, owner(), fx.workspace.id, { title: 'Other' });
        const foreignList = await apiCreateList(t, owner(), other.id);
        events.clear();
        expectError(
          await move(a0!.id, { listId: foreignList.id, afterCardId: null }),
          422,
          ErrorCode.LIST_BOARD_MISMATCH,
        );
        const stored = await t.prisma.card.findUniqueOrThrow({ where: { id: a0!.id } });
        expect(stored.listId).toBe(listA);
        expect(events.names()).toEqual([]);
      });

      it('answers 422 LIST_BOARD_MISMATCH for a list that does not exist, like a foreign one', async () => {
        const [a0] = await makeCards(listA, ['a0']);
        expectError(
          await move(a0!.id, { listId: randomUUID(), afterCardId: null }),
          422,
          ErrorCode.LIST_BOARD_MISMATCH,
        );
      });

      it('answers 422 (not 409) when both the list and the anchor are wrong', async () => {
        const [a0, a1] = await makeCards(listA, ['a0', 'a1']);
        const other = await apiCreateBoard(t, owner(), fx.workspace.id, { title: 'Other' });
        const foreignList = await apiCreateList(t, owner(), other.id);
        expectError(
          await move(a1!.id, { listId: foreignList.id, afterCardId: a0!.id }),
          422,
          ErrorCode.LIST_BOARD_MISMATCH,
        );
      });
    });

    it.each([
      ['no listId', { afterCardId: null }],
      ['no afterCardId', { listId: randomUUID() }],
      ['a malformed afterCardId', { listId: randomUUID(), afterCardId: 'x' }],
    ])('answers 400 VALIDATION_ERROR for %s', async (_label, body) => {
      const [card] = await makeCards(listA, ['c']);
      expectError(await move(card!.id, body), 400, ErrorCode.VALIDATION_ERROR);
    });

    it('answers 404 for an unknown card', async () => {
      expectError(
        await move(randomUUID(), { listId: listA, afterCardId: null }),
        404,
        ErrorCode.NOT_FOUND,
      );
    });

    describe('ordering guarantees', () => {
      it('keeps the order of 50 random moves identical to an in-memory model', async () => {
        const random = seededRandom(20_261_212);
        const listC = (await apiCreateList(t, owner(), boardId, { title: 'C' })).id;
        const lists = [listA, listB, listC];
        // Model: ordered card ids per list.
        const model = new Map<string, string[]>();
        for (const [index, listId] of lists.entries()) {
          const cards = await makeCards(
            listId,
            [0, 1, 2, 3].map((n) => `l${index}-c${n}`),
          );
          model.set(
            listId,
            cards.map((card) => card.id),
          );
        }
        const allIds = [...model.values()].flat();

        const assertMatchesModel = async (step: number) => {
          const detail = await apiGetBoard(t, owner(), boardId);
          for (const [listId, expected] of model) {
            const actual = detail.cards
              .filter((card) => card.listId === listId)
              .sort(compareByPosition)
              .map((card) => card.id);
            expect({ step, listId, actual }).toEqual({ step, listId, actual: expected });
          }
          expect(detail.cards).toHaveLength(allIds.length);
        };

        for (let step = 1; step <= 50; step += 1) {
          const cardId = allIds[Math.floor(random() * allIds.length)]!;
          const targetListId = lists[Math.floor(random() * lists.length)]!;
          for (const ids of model.values()) {
            const at = ids.indexOf(cardId);
            if (at !== -1) {
              ids.splice(at, 1);
            }
          }
          const target = model.get(targetListId)!;
          // -1 = top of the list, otherwise right after target[index].
          const after = Math.floor(random() * (target.length + 1)) - 1;
          const afterCardId = after === -1 ? null : target[after]!;
          target.splice(after + 1, 0, cardId);

          const res = await move(cardId, { listId: targetListId, afterCardId }, owner());
          expect({ step, status: res.status }).toEqual({ step, status: 200 });
          if (step % 10 === 0) {
            await assertMatchesModel(step);
          }
        }
        await assertMatchesModel(50);
      });

      it('orders cards that share a position by id and drops a moved card after the duplicates', async () => {
        const low = '00000000-0000-4000-8000-000000000001';
        const high = 'ffffffff-0000-4000-8000-000000000002';
        for (const id of [high, low]) {
          await t.prisma.card.create({
            data: {
              id,
              boardId,
              listId: listA,
              title: id,
              position: 'a5',
              createdById: fx.owner.id,
            },
          });
        }
        expect(await order(listA)).toEqual([low, high]);

        const mover = await apiCreateCard(t, owner(), listB, { title: 'mover' });
        await move(mover.id, { listId: listA, afterCardId: low }, owner()).expect(200);
        // It lands after BOTH duplicates, never between them.
        expect(await order(listA)).toEqual([low, high, mover.id]);
        const stored = await t.prisma.card.findUniqueOrThrow({ where: { id: mover.id } });
        expect(stored.position > 'a5').toBe(true);
      });

      it('lets two simultaneous moves into the same gap both succeed with a deterministic order', async () => {
        for (let round = 0; round < 5; round += 1) {
          await t.prisma.card.deleteMany();
          const [first, second] = await makeCards(listA, ['first', 'second']);
          const movers = await makeCards(listB, ['x', 'y']);

          const results = await Promise.all(
            movers.map((card) => move(card.id, { listId: listA, afterCardId: first!.id }, owner())),
          );
          expect(results.map((res) => res.status)).toEqual([200, 200]);

          const detail = await apiGetBoard(t, owner(), boardId);
          const inA = detail.cards.filter((card) => card.listId === listA).sort(compareByPosition);
          // first and second keep their relative place; x and y sit in the gap between them.
          expect(inA[0]!.id).toBe(first!.id);
          expect(inA[3]!.id).toBe(second!.id);
          expect(new Set(inA.slice(1, 3).map((card) => card.id))).toEqual(
            new Set(movers.map((card) => card.id)),
          );
          // Deterministic: reading again yields exactly the same order.
          expect(await order(listA)).toEqual(inA.map((card) => card.id));
          // Equal keys (the race) are ordered by id.
          const [m1, m2] = inA.slice(1, 3);
          if (m1!.position === m2!.position) {
            expect(m1!.id < m2!.id).toBe(true);
          }
        }
      });
    });
  });

  describe('GET /boards/:boardId with real child rows (raw SQL of card.queries.ts)', () => {
    it('aggregates assignees, labels and counters per card without cross-multiplying them', async () => {
      const [rich, plain, emptyDesc] = await makeCards(listA, ['rich', 'plain', 'emptyDesc']);
      const [inB] = await makeCards(listB, ['inB']);

      const labels = [];
      for (const [name, color] of [
        ['Bug', 'RED'],
        ['Feature', 'GREEN'],
        ['Docs', 'SKY'],
      ] as const) {
        labels.push(await t.prisma.label.create({ data: { boardId, name, color } }));
      }
      // rich: 2 labels x 3 assignees x 3 comments x 2 attachments = 36 rows in a naive JOIN.
      await t.prisma.cardLabel.createMany({
        data: [labels[0]!, labels[1]!].map((label) => ({ cardId: rich!.id, labelId: label.id })),
      });
      const assignedBase = Date.parse('2030-01-01T00:00:00Z');
      const assignees = [fx.members[0]!, fx.owner, fx.admins[0]!];
      // Inserted in reverse: the API must order by assignedAt, then userId.
      for (const [index, user] of [...assignees.entries()].reverse()) {
        await t.prisma.cardAssignee.create({
          data: {
            cardId: rich!.id,
            userId: user.id,
            assignedAt: new Date(assignedBase + index * 1000),
          },
        });
      }
      for (let n = 0; n < 3; n += 1) {
        await t.prisma.comment.create({
          data: { cardId: rich!.id, authorId: fx.owner.id, body: `c${n}` },
        });
      }
      for (let n = 0; n < 2; n += 1) {
        await t.prisma.attachment.create({
          data: {
            cardId: rich!.id,
            publicId: `taskflow/test/${n}-${randomUUID()}`,
            resourceType: 'raw',
            url: `https://res.example.test/${n}.pdf`,
            fileName: `${n}.pdf`,
            mimeType: 'application/pdf',
            sizeBytes: 10,
          },
        });
      }
      await t.prisma.card.update({ where: { id: rich!.id }, data: { description: 'text' } });
      await t.prisma.card.update({ where: { id: emptyDesc!.id }, data: { description: '' } });
      await t.prisma.cardLabel.create({ data: { cardId: inB!.id, labelId: labels[2]!.id } });
      await t.prisma.comment.create({
        data: { cardId: inB!.id, authorId: fx.owner.id, body: 'only one' },
      });

      const detail = await apiGetBoard(t, member(), boardId);
      const byId = new Map(detail.cards.map((card) => [card.id, card]));

      const richCard = byId.get(rich!.id)!;
      expect(richCard.assigneeIds).toEqual(assignees.map((user) => user.id));
      expect(richCard.labelIds).toEqual([labels[0]!.id, labels[1]!.id].sort());
      expect(richCard).toMatchObject({ commentCount: 3, attachmentCount: 2, hasDescription: true });

      expect(byId.get(plain!.id)).toMatchObject({
        assigneeIds: [],
        labelIds: [],
        commentCount: 0,
        attachmentCount: 0,
        checklistTotal: 0,
        checklistDone: 0,
        hasDescription: false,
      });
      expect(byId.get(emptyDesc!.id)!.hasDescription).toBe(false);
      expect(byId.get(inB!.id)).toMatchObject({
        labelIds: [labels[2]!.id],
        commentCount: 1,
        attachmentCount: 0,
        checklistTotal: 0,
        checklistDone: 0,
        listId: listB,
      });
      expect(detail.labels.map((label) => label.name)).toEqual(['Bug', 'Feature', 'Docs']);
    });

    it('matches the DTO of the single-card endpoint for the same card', async () => {
      const card = await apiCreateCard(t, owner(), listA, { title: 'Same everywhere' });
      await t.prisma.cardAssignee.create({ data: { cardId: card.id, userId: fx.owner.id } });
      const label = await t.prisma.label.create({ data: { boardId, name: 'L', color: 'BLUE' } });
      await t.prisma.cardLabel.create({ data: { cardId: card.id, labelId: label.id } });
      await t.prisma.comment.create({
        data: { cardId: card.id, authorId: fx.owner.id, body: 'x' },
      });
      await t.prisma.checklistItem.createMany({
        data: [
          { cardId: card.id, title: 'done', done: true, position: 'a0' },
          { cardId: card.id, title: 'open', position: 'a1' },
        ],
      });
      await t
        .patch(
          `/cards/${card.id}`,
          { description: 'd', dueAt: '2030-01-01T00:00:00Z' },
          { token: owner() },
        )
        .expect(200);

      const fromBoard = (await apiGetBoard(t, owner(), boardId)).cards.find(
        (item) => item.id === card.id,
      )!;
      const detailRes = await t.get(`/cards/${card.id}`, { token: owner() }).expect(200);
      const { description, attachments, checklist, ...summary } = cardDetailDtoSchema.parse(
        detailRes.body,
      );
      expect(description).toBe('d');
      expect(attachments).toEqual([]);
      expect(checklist.map((item) => item.title)).toEqual(['done', 'open']);
      expect(summary).toMatchObject({ checklistTotal: 2, checklistDone: 1 });
      expect(summary).toEqual(fromBoard);
    });

    it('sorts byte-wise like COLLATE "C": upper-case keys before lower-case ones', async () => {
      for (const key of ['a1', 'Zz', 'a0V', 'b0', 'a0', 'Z0']) {
        await t.prisma.card.create({
          data: { boardId, listId: listA, title: key, position: key, createdById: fx.owner.id },
        });
      }
      const detail = await apiGetBoard(t, owner(), boardId);
      expect(detail.cards.map((card) => card.position)).toEqual([
        'Z0',
        'Zz',
        'a0',
        'a0V',
        'a1',
        'b0',
      ]);
    });

    it('never returns cards, labels or lists of other boards or workspaces', async () => {
      const mine = await apiCreateCard(t, owner(), listA, { title: 'mine' });
      const otherBoard = await apiCreateBoard(t, owner(), fx.workspace.id, { title: 'Other' });
      const otherList = await apiCreateList(t, owner(), otherBoard.id);
      await apiCreateCard(t, owner(), otherList.id, { title: 'foreign' });
      await t.prisma.label.create({
        data: { boardId: otherBoard.id, name: 'Foreign', color: 'RED' },
      });
      const stranger = await createWorkspaceWithMembers(t);
      const strangerBoard = await apiCreateBoard(t, stranger.owner.token, stranger.workspace.id);
      const strangerList = await apiCreateList(t, stranger.owner.token, strangerBoard.id);
      await apiCreateCard(t, stranger.owner.token, strangerList.id, { title: 'stranger' });

      const detail = await apiGetBoard(t, owner(), boardId);
      expect(detail.cards.map((card) => card.id)).toEqual([mine.id]);
      expect(detail.lists.map((list) => list.id)).toEqual([listA, listB]);
      expect(detail.labels).toEqual([]);
      expect(detail.members.map((m) => m.userId)).toEqual([
        fx.owner.id,
        fx.admins[0]!.id,
        fx.members[0]!.id,
      ]);
    });

    it('returns an empty cards array for a new board and copes with 200 cards', async () => {
      expect((await apiGetBoard(t, owner(), boardId)).cards).toEqual([]);
      await t.prisma.card.createMany({
        data: Array.from({ length: 200 }, (_, n) => ({
          boardId,
          listId: n % 2 === 0 ? listA : listB,
          title: `bulk ${n}`,
          position: `a${String(n).padStart(3, '0')}`,
          createdById: fx.owner.id,
        })),
      });
      const detail = await apiGetBoard(t, owner(), boardId);
      expect(detail.cards).toHaveLength(200);
      expect(detail.cards.every((card) => card.assigneeIds.length === 0)).toBe(true);
    });
  });
});
