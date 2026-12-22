import { randomUUID } from 'node:crypto';
import { boardDtoSchema, ErrorCode, listDtoSchema } from '@taskflow/shared';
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

/** US-BOARD-01 (boards), US-BOARD-02 (lists); routes of spec 8.5. */
describe('boards and lists (e2e)', () => {
  let t: TestApp;
  let events: EventSpy;
  let fx: WorkspaceFixture;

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
    events.clear();
  });

  const owner = () => fx.owner.token;
  const admin = () => fx.admins[0]!.token;
  const member = () => fx.members[0]!.token;
  const outsider = () => fx.outsider.token;

  /** Lists of a board as the API returns them. */
  async function listTitles(boardId: string): Promise<string[]> {
    return (await apiGetBoard(t, owner(), boardId)).lists.map((list) => list.title);
  }

  describe('POST /workspaces/:workspaceId/boards (US-BOARD-01 AC1)', () => {
    it('creates a board without lists, remembering the creator; default color BLUE', async () => {
      const res = await t
        .post(
          `/workspaces/${fx.workspace.id}/boards`,
          { title: '  Roadmap  ' },
          { token: member() },
        )
        .expect(201);
      const board = boardDtoSchema.parse(res.body);
      expect(board).toMatchObject({
        title: 'Roadmap',
        color: 'BLUE',
        workspaceId: fx.workspace.id,
        createdById: fx.members[0]!.id,
      });
      expect((await apiGetBoard(t, owner(), board.id)).lists).toEqual([]);
      expect(events.names()).toEqual(['board.created']);
    });

    it('accepts a color from the palette', async () => {
      const board = await apiCreateBoard(t, admin(), fx.workspace.id, { color: 'TEAL' });
      expect(board.color).toBe('TEAL');
    });

    it.each([
      ['an empty title', { title: '   ' }],
      ['a title of 81 characters', { title: 'x'.repeat(81) }],
      ['a color outside the palette', { title: 'Ok', color: 'MAGENTA' }],
      ['no title', {}],
    ])('answers 400 VALIDATION_ERROR for %s and emits nothing', async (_label, body) => {
      const res = await t.post(`/workspaces/${fx.workspace.id}/boards`, body, { token: owner() });
      expectError(res, 400, ErrorCode.VALIDATION_ERROR);
      expect(events.names()).toEqual([]);
    });

    it('accepts a title of exactly 80 characters', async () => {
      const board = await apiCreateBoard(t, owner(), fx.workspace.id, { title: 'x'.repeat(80) });
      expect(board.title).toHaveLength(80);
    });
  });

  describe('GET /workspaces/:workspaceId/boards', () => {
    it('lists the boards newest first for every role', async () => {
      const first = await apiCreateBoard(t, owner(), fx.workspace.id, { title: 'First' });
      const second = await apiCreateBoard(t, owner(), fx.workspace.id, { title: 'Second' });
      const other = await createWorkspaceWithMembers(t);
      await apiCreateBoard(t, other.owner.token, other.workspace.id, { title: 'Other workspace' });

      for (const token of [owner(), admin(), member()]) {
        const res = await t.get(`/workspaces/${fx.workspace.id}/boards`, { token }).expect(200);
        const boards = (res.body as unknown[]).map((item) => boardDtoSchema.parse(item));
        expect(boards.map((board) => board.id)).toEqual([second.id, first.id]);
      }
    });
  });

  describe('GET /boards/:boardId', () => {
    it('returns lists and cards in (position, id) order with the caller role and members', async () => {
      const board = await apiCreateBoard(t, owner(), fx.workspace.id, { title: 'Detail' });
      const a = await apiCreateList(t, owner(), board.id, { title: 'A' });
      const b = await apiCreateList(t, owner(), board.id, { title: 'B' });
      const cardsA = [
        await apiCreateCard(t, owner(), a.id, { title: 'A1' }),
        await apiCreateCard(t, owner(), a.id, { title: 'A2' }),
      ];
      const cardB = await apiCreateCard(t, owner(), b.id, { title: 'B1' });

      const detail = await apiGetBoard(t, member(), board.id);
      expect(detail.myRole).toBe('MEMBER');
      expect(detail.board.id).toBe(board.id);
      expect(detail.lists.map((list) => list.title)).toEqual(['A', 'B']);
      // Cards come ordered by (position, id) for the whole board, so cards of different lists
      // interleave; the client groups them per list (spec 6.4). Each list is in order.
      const inList = (listId: string) =>
        detail.cards.filter((card) => card.listId === listId).map((card) => card.id);
      expect(inList(a.id)).toEqual([cardsA[0]!.id, cardsA[1]!.id]);
      expect(inList(b.id)).toEqual([cardB.id]);
      expect(detail.cards).toHaveLength(3);
      expect(detail.labels).toEqual([]);
      expect(detail.members.map((m) => m.role)).toEqual(['OWNER', 'ADMIN', 'MEMBER']);
      expect(detail.members.map((m) => m.userId)).toEqual([
        fx.owner.id,
        fx.admins[0]!.id,
        fx.members[0]!.id,
      ]);
    });

    it('does not expose boards of other workspaces: 404 for an outsider', async () => {
      const board = await apiCreateBoard(t, owner(), fx.workspace.id);
      expectError(
        await t.get(`/boards/${board.id}`, { token: outsider() }),
        404,
        ErrorCode.NOT_FOUND,
      );
    });
  });

  describe('PATCH /boards/:boardId (US-BOARD-01 AC2)', () => {
    it('lets a MEMBER rename the board they created', async () => {
      const board = await apiCreateBoard(t, member(), fx.workspace.id, { title: 'Mine' });
      events.clear();
      const res = await t
        .patch(`/boards/${board.id}`, { title: 'Renamed', color: 'RED' }, { token: member() })
        .expect(200);
      expect(boardDtoSchema.parse(res.body)).toMatchObject({ title: 'Renamed', color: 'RED' });
      expect(events.names()).toEqual(['board.updated']);
    });

    it('answers 403 FORBIDDEN to a MEMBER who did not create the board', async () => {
      const board = await apiCreateBoard(t, owner(), fx.workspace.id, { title: 'Owner board' });
      events.clear();
      const res = await t.patch(`/boards/${board.id}`, { title: 'Hijack' }, { token: member() });
      expectError(res, 403, ErrorCode.FORBIDDEN);
      expect((await apiGetBoard(t, owner(), board.id)).board.title).toBe('Owner board');
      expect(events.names()).toEqual([]);
    });

    it('lets ADMIN and OWNER rename any board', async () => {
      const board = await apiCreateBoard(t, member(), fx.workspace.id, { title: 'Member board' });
      await t.patch(`/boards/${board.id}`, { title: 'By admin' }, { token: admin() }).expect(200);
      await t.patch(`/boards/${board.id}`, { title: 'By owner' }, { token: owner() }).expect(200);
      expect((await apiGetBoard(t, owner(), board.id)).board.title).toBe('By owner');
    });

    it('keeps a board whose creator was removed renamable by OWNER/ADMIN only', async () => {
      const creator = await createActor(t);
      await addMember(t.prisma, fx.workspace.id, creator.id, 'MEMBER');
      const board = await apiCreateBoard(t, creator.token, fx.workspace.id, { title: 'Orphan' });
      await t.prisma.user.delete({ where: { id: creator.id } });
      expectError(
        await t.patch(`/boards/${board.id}`, { title: 'x' }, { token: member() }),
        403,
        ErrorCode.FORBIDDEN,
      );
      await t.patch(`/boards/${board.id}`, { title: 'Adopted' }, { token: admin() }).expect(200);
    });

    it('emits nothing and writes nothing when the values do not change', async () => {
      const board = await apiCreateBoard(t, owner(), fx.workspace.id, { title: 'Same' });
      events.clear();
      const before = await t.prisma.board.findUniqueOrThrow({ where: { id: board.id } });
      await t.patch(`/boards/${board.id}`, { title: 'Same' }, { token: owner() }).expect(200);
      await t.patch(`/boards/${board.id}`, {}, { token: owner() }).expect(200);
      const after = await t.prisma.board.findUniqueOrThrow({ where: { id: board.id } });
      expect(after.updatedAt).toEqual(before.updatedAt);
      expect(events.names()).toEqual([]);
    });

    it('answers 400 for an invalid title', async () => {
      const board = await apiCreateBoard(t, owner(), fx.workspace.id);
      expectError(
        await t.patch(`/boards/${board.id}`, { title: '' }, { token: owner() }),
        400,
        ErrorCode.VALIDATION_ERROR,
      );
    });
  });

  describe('DELETE /boards/:boardId (US-BOARD-01 AC3)', () => {
    it('answers 403 to a MEMBER, even for the board they created', async () => {
      const board = await apiCreateBoard(t, member(), fx.workspace.id);
      events.clear();
      expectError(
        await t.delete(`/boards/${board.id}`, { token: member() }),
        403,
        ErrorCode.FORBIDDEN,
      );
      expect(await t.prisma.board.count({ where: { id: board.id } })).toBe(1);
      expect(events.names()).toEqual([]);
    });

    it.each([
      ['ADMIN', admin],
      ['OWNER', owner],
    ])('%s deletes the board with every list, card, label and comment', async (_role, token) => {
      const board = await apiCreateBoard(t, owner(), fx.workspace.id);
      const list = await apiCreateList(t, owner(), board.id);
      const card = await apiCreateCard(t, owner(), list.id);
      const label = await t.prisma.label.create({
        data: { boardId: board.id, name: 'Bug', color: 'RED' },
      });
      await t.prisma.cardLabel.create({ data: { cardId: card.id, labelId: label.id } });
      await t.prisma.comment.create({
        data: { cardId: card.id, authorId: fx.owner.id, body: 'hello' },
      });
      const survivor = await apiCreateBoard(t, owner(), fx.workspace.id, { title: 'Survivor' });
      const survivorList = await apiCreateList(t, owner(), survivor.id);
      await apiCreateCard(t, owner(), survivorList.id);
      events.clear();

      await t.delete(`/boards/${board.id}`, { token: token() }).expect(204);

      expect(
        await Promise.all([
          t.prisma.board.count({ where: { id: board.id } }),
          t.prisma.list.count({ where: { boardId: board.id } }),
          t.prisma.card.count({ where: { boardId: board.id } }),
          t.prisma.label.count({ where: { boardId: board.id } }),
          t.prisma.cardLabel.count(),
          t.prisma.comment.count(),
        ]),
      ).toEqual([0, 0, 0, 0, 0, 0]);
      expect(await t.prisma.card.count({ where: { boardId: survivor.id } })).toBe(1);
      expect(events.names()).toEqual(['board.deleted']);
      expectError(await t.get(`/boards/${board.id}`, { token: owner() }), 404, ErrorCode.NOT_FOUND);
    });

    it('answers 404 the second time', async () => {
      const board = await apiCreateBoard(t, owner(), fx.workspace.id);
      await t.delete(`/boards/${board.id}`, { token: owner() }).expect(204);
      expectError(
        await t.delete(`/boards/${board.id}`, { token: owner() }),
        404,
        ErrorCode.NOT_FOUND,
      );
    });
  });

  describe('POST /boards/:boardId/lists (US-BOARD-02 AC1)', () => {
    it('appends every new list after the last one, for any role', async () => {
      const board = await apiCreateBoard(t, owner(), fx.workspace.id);
      const first = await apiCreateList(t, member(), board.id, { title: 'One' });
      const second = await apiCreateList(t, admin(), board.id, { title: 'Two' });
      const third = await apiCreateList(t, owner(), board.id, { title: 'Three' });
      expect(first.position < second.position).toBe(true);
      expect(second.position < third.position).toBe(true);
      expect(await listTitles(board.id)).toEqual(['One', 'Two', 'Three']);
      expect(events.names().filter((name) => name === 'list.created')).toHaveLength(3);
    });

    it('uses the client-generated id', async () => {
      const board = await apiCreateBoard(t, owner(), fx.workspace.id);
      const id = randomUUID();
      const list = await apiCreateList(t, owner(), board.id, { id, title: 'Client made' });
      expect(list.id).toBe(id);
    });

    it('answers 409 ID_ALREADY_EXISTS for a duplicate id and emits no event', async () => {
      const board = await apiCreateBoard(t, owner(), fx.workspace.id);
      const existing = await apiCreateList(t, owner(), board.id, { title: 'Existing' });
      events.clear();
      const res = await t.post(
        `/boards/${board.id}/lists`,
        { id: existing.id, title: 'Duplicate' },
        { token: owner() },
      );
      expectError(res, 409, ErrorCode.ID_ALREADY_EXISTS);
      expect(await listTitles(board.id)).toEqual(['Existing']);
      expect(events.names()).toEqual([]);
    });

    it.each([
      ['an empty title', { title: '' }],
      ['a title of 61 characters', { title: 'x'.repeat(61) }],
      ['a malformed id', { id: 'not-a-uuid', title: 'Ok' }],
    ])('answers 400 for %s', async (_label, body) => {
      const board = await apiCreateBoard(t, owner(), fx.workspace.id);
      expectError(
        await t.post(`/boards/${board.id}/lists`, body, { token: owner() }),
        400,
        ErrorCode.VALIDATION_ERROR,
      );
    });
  });

  describe('PATCH /lists/:listId', () => {
    it('renames the list for a MEMBER and emits list.updated once', async () => {
      const board = await apiCreateBoard(t, owner(), fx.workspace.id);
      const list = await apiCreateList(t, owner(), board.id, { title: 'Old' });
      events.clear();
      const res = await t.patch(`/lists/${list.id}`, { title: ' New ' }, { token: member() });
      expect(res.status).toBe(200);
      expect(listDtoSchema.parse(res.body)).toMatchObject({ id: list.id, title: 'New' });
      expect(events.names()).toEqual(['list.updated']);

      events.clear();
      await t.patch(`/lists/${list.id}`, { title: 'New' }, { token: member() }).expect(200);
      expect(events.names()).toEqual([]);
    });

    it('answers 400 for an empty title', async () => {
      const board = await apiCreateBoard(t, owner(), fx.workspace.id);
      const list = await apiCreateList(t, owner(), board.id);
      expectError(
        await t.patch(`/lists/${list.id}`, { title: '' }, { token: owner() }),
        400,
        ErrorCode.VALIDATION_ERROR,
      );
    });
  });

  describe('list colors (US-LIST-02)', () => {
    const colorsOf = async (boardId: string) =>
      (await apiGetBoard(t, owner(), boardId)).lists.map((list) => list.color);

    it('hands out the cycle to new lists and keeps an explicit color', async () => {
      const board = await apiCreateBoard(t, owner(), fx.workspace.id);
      for (let i = 0; i < 6; i += 1) {
        await apiCreateList(t, member(), board.id);
      }
      expect(await colorsOf(board.id)).toEqual([
        'BLUE',
        'PURPLE',
        'ORANGE',
        'PINK',
        'GREEN',
        'BLUE',
      ]);

      const teal = await t
        .post(`/boards/${board.id}/lists`, { title: 'T', color: 'TEAL' }, { token: member() })
        .expect(201);
      expect(listDtoSchema.parse(teal.body).color).toBe('TEAL');
      // A hand-picked color outside the cycle starts it over.
      expect((await apiCreateList(t, member(), board.id)).color).toBe('BLUE');
    });

    it('lets a MEMBER recolor a list without a title and reports the change', async () => {
      const board = await apiCreateBoard(t, owner(), fx.workspace.id);
      const list = await apiCreateList(t, owner(), board.id, { title: 'Keep me' });
      events.clear();
      const res = await t
        .patch(`/lists/${list.id}`, { color: 'PINK' }, { token: member() })
        .expect(200);
      expect(listDtoSchema.parse(res.body)).toMatchObject({ title: 'Keep me', color: 'PINK' });
      expect(events.names()).toEqual(['list.updated']);
      expect(events.payloads('list.updated')[0]).toMatchObject({
        list: { id: list.id, color: 'PINK' },
        changes: [{ field: 'color', from: 'BLUE', to: 'PINK' }],
      });
      // A color change is not part of the activity log (US-LIST-02 AC2).
      expect(await t.prisma.activity.count({ where: { type: 'LIST_RENAMED' } })).toBe(0);

      events.clear();
      await t.patch(`/lists/${list.id}`, { color: 'PINK' }, { token: member() }).expect(200);
      await t.patch(`/lists/${list.id}`, {}, { token: member() }).expect(200);
      expect(events.names()).toEqual([]);
    });

    it.each([{ color: 'RED' }, { color: 'blue' }, { color: null }])(
      'answers 400 for %j',
      async (body) => {
        const board = await apiCreateBoard(t, owner(), fx.workspace.id);
        const list = await apiCreateList(t, owner(), board.id);
        expectError(
          await t.patch(`/lists/${list.id}`, body, { token: owner() }),
          400,
          ErrorCode.VALIDATION_ERROR,
        );
        expect(await colorsOf(board.id)).toEqual(['BLUE']);
      },
    );
  });

  describe('POST /lists/:listId/move (US-BOARD-02 AC2)', () => {
    let boardId: string;
    let ids: Record<'a' | 'b' | 'c' | 'd', string>;

    beforeEach(async () => {
      boardId = (await apiCreateBoard(t, owner(), fx.workspace.id)).id;
      ids = {
        a: (await apiCreateList(t, owner(), boardId, { title: 'A' })).id,
        b: (await apiCreateList(t, owner(), boardId, { title: 'B' })).id,
        c: (await apiCreateList(t, owner(), boardId, { title: 'C' })).id,
        d: (await apiCreateList(t, owner(), boardId, { title: 'D' })).id,
      };
      events.clear();
    });

    const positions = async () =>
      Object.fromEntries(
        (await t.prisma.list.findMany({ where: { boardId } })).map((l) => [l.title, l.position]),
      );

    it('moves to the top with afterListId = null', async () => {
      const res = await t
        .post(`/lists/${ids.c}/move`, { afterListId: null }, { token: member() })
        .expect(200);
      expect(listDtoSchema.parse(res.body).id).toBe(ids.c);
      expect(await listTitles(boardId)).toEqual(['C', 'A', 'B', 'D']);
      expect(events.names()).toEqual(['list.moved']);
    });

    it('moves into the middle', async () => {
      await t.post(`/lists/${ids.d}/move`, { afterListId: ids.a }, { token: owner() }).expect(200);
      expect(await listTitles(boardId)).toEqual(['A', 'D', 'B', 'C']);
    });

    it('moves to the end', async () => {
      await t.post(`/lists/${ids.a}/move`, { afterListId: ids.d }, { token: admin() }).expect(200);
      expect(await listTitles(boardId)).toEqual(['B', 'C', 'D', 'A']);
    });

    it('writes only the moved list', async () => {
      const before = await positions();
      await t.post(`/lists/${ids.d}/move`, { afterListId: ids.a }, { token: owner() }).expect(200);
      const after = await positions();
      expect(after.A).toBe(before.A);
      expect(after.B).toBe(before.B);
      expect(after.C).toBe(before.C);
      expect(after.D).not.toBe(before.D);
    });

    it('is a no-op (200, no event) when the list is already there', async () => {
      const before = await positions();
      await t.post(`/lists/${ids.b}/move`, { afterListId: ids.a }, { token: owner() }).expect(200);
      expect(await positions()).toEqual(before);
      expect(events.names()).toEqual([]);
    });

    it('answers 409 POSITION_CONFLICT when dropped after itself', async () => {
      const res = await t.post(`/lists/${ids.b}/move`, { afterListId: ids.b }, { token: owner() });
      expectError(res, 409, ErrorCode.POSITION_CONFLICT);
      expect(events.names()).toEqual([]);
    });

    it('answers 409 POSITION_CONFLICT for an unknown afterListId', async () => {
      const res = await t.post(
        `/lists/${ids.b}/move`,
        { afterListId: randomUUID() },
        { token: owner() },
      );
      expectError(res, 409, ErrorCode.POSITION_CONFLICT);
    });

    it('answers 409 POSITION_CONFLICT for an afterListId of another board', async () => {
      const other = await apiCreateBoard(t, owner(), fx.workspace.id, { title: 'Other' });
      const foreign = await apiCreateList(t, owner(), other.id);
      const res = await t.post(
        `/lists/${ids.b}/move`,
        { afterListId: foreign.id },
        { token: owner() },
      );
      expectError(res, 409, ErrorCode.POSITION_CONFLICT);
      expect(await listTitles(boardId)).toEqual(['A', 'B', 'C', 'D']);
    });

    it('answers 400 for a missing afterListId', async () => {
      expectError(
        await t.post(`/lists/${ids.b}/move`, {}, { token: owner() }),
        400,
        ErrorCode.VALIDATION_ERROR,
      );
    });
  });

  describe('DELETE /lists/:listId (US-BOARD-02 AC4)', () => {
    it('answers 403 to a MEMBER and keeps the list and its cards', async () => {
      const board = await apiCreateBoard(t, owner(), fx.workspace.id);
      const list = await apiCreateList(t, owner(), board.id);
      await apiCreateCard(t, owner(), list.id);
      events.clear();
      expectError(
        await t.delete(`/lists/${list.id}`, { token: member() }),
        403,
        ErrorCode.FORBIDDEN,
      );
      expect(await t.prisma.card.count({ where: { listId: list.id } })).toBe(1);
      expect(events.names()).toEqual([]);
    });

    it.each([
      ['ADMIN', admin],
      ['OWNER', owner],
    ])('%s deletes the list and cascades to its cards only', async (_role, token) => {
      const board = await apiCreateBoard(t, owner(), fx.workspace.id);
      const doomed = await apiCreateList(t, owner(), board.id, { title: 'Doomed' });
      const kept = await apiCreateList(t, owner(), board.id, { title: 'Kept' });
      const doomedCard = await apiCreateCard(t, owner(), doomed.id);
      await t.prisma.comment.create({
        data: { cardId: doomedCard.id, authorId: fx.owner.id, body: 'bye' },
      });
      await apiCreateCard(t, owner(), kept.id);
      events.clear();

      await t.delete(`/lists/${doomed.id}`, { token: token() }).expect(204);

      expect(await t.prisma.card.count({ where: { listId: doomed.id } })).toBe(0);
      expect(await t.prisma.comment.count()).toBe(0);
      expect(await t.prisma.card.count({ where: { listId: kept.id } })).toBe(1);
      expect(await listTitles(board.id)).toEqual(['Kept']);
      expect(events.names()).toEqual(['list.deleted']);
      const payload = events.payloads('list.deleted')[0] as { cardIds: string[] };
      expect(payload.cardIds).toEqual([doomedCard.id]);
    });
  });
});
