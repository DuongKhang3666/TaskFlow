import { randomUUID } from 'node:crypto';
import {
  type CardSummaryDto,
  ErrorCode,
  type Paginated,
  searchCardResultDtoSchema,
  type SearchCardResultDto,
} from '@taskflow/shared';
import { z } from 'zod';
import {
  apiCreateBoard,
  apiCreateCard,
  apiCreateList,
  createActor,
  createTestApp,
  createWorkspaceWithMembers,
  expectError,
  resetDb,
  type TestApp,
  type WorkspaceFixture,
} from './helpers';

const pageSchema = z.object({
  items: z.array(searchCardResultDtoSchema),
  nextCursor: z.string().nullable(),
});

/** US-SEARCH-02, route of spec 8.8; `updatedAt` bump of assignee/label changes (WP 2.6). */
describe('search (e2e)', () => {
  let t: TestApp;
  let fx: WorkspaceFixture;
  let boardA: string;
  let boardB: string;
  let listA: string;
  let listB: string;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.prisma);
    fx = await createWorkspaceWithMembers(t);
    boardA = (await apiCreateBoard(t, fx.owner.token, fx.workspace.id, { title: 'Alpha' })).id;
    boardB = (await apiCreateBoard(t, fx.owner.token, fx.workspace.id, { title: 'Beta' })).id;
    listA = (await apiCreateList(t, fx.owner.token, boardA, { title: 'Todo' })).id;
    listB = (await apiCreateList(t, fx.owner.token, boardB, { title: 'Doing' })).id;
  });

  const owner = () => fx.owner.token;
  const url = (qs = '', workspaceId = fx.workspace.id) =>
    `/workspaces/${workspaceId}/search/cards${qs ? `?${qs}` : ''}`;

  async function search(qs = '', token = owner()): Promise<Paginated<SearchCardResultDto>> {
    const res = await t.get(url(qs), { token }).expect(200);
    return pageSchema.parse(res.body);
  }
  const titles = (page: Paginated<SearchCardResultDto>) => page.items.map((r) => r.card.title);
  const card = (listId: string, title: string, description?: string): Promise<CardSummaryDto> =>
    apiCreateCard(t, owner(), listId, { title }).then(async (created) => {
      if (description !== undefined) {
        await t.patch(`/cards/${created.id}`, { description }, { token: owner() }).expect(200);
      }
      return created;
    });
  /** Pins `updated_at` so ordering assertions do not depend on the clock. */
  const setUpdatedAt = (id: string, iso: string) =>
    t.prisma.$executeRaw`UPDATE cards SET updated_at = ${new Date(iso)} WHERE id = ${id}::uuid`;

  describe('access', () => {
    it('answers 401 without a token, 404 to a non-member and 404 to an unknown workspace', async () => {
      expectError(await t.get(url('q=ab')), 401, ErrorCode.UNAUTHORIZED);
      expectError(await t.get(url('q=ab'), { token: fx.outsider.token }), 404, ErrorCode.NOT_FOUND);
      expectError(
        await t.get(url('q=ab', randomUUID()), { token: owner() }),
        404,
        ErrorCode.NOT_FOUND,
      );
    });

    it.each(['owner', 'admin', 'member'] as const)('lets the %s search', async (who) => {
      await card(listA, 'Findable');
      const token =
        who === 'owner' ? owner() : who === 'admin' ? fx.admins[0]!.token : fx.members[0]!.token;
      expect(titles(await search('q=find', token))).toEqual(['Findable']);
    });

    it('never returns cards of another workspace', async () => {
      await card(listA, 'Shared word');
      const other = await createActor(t);
      const ws = await t.post('/workspaces', { name: 'Other' }, { token: other.token }).expect(201);
      const board = await apiCreateBoard(t, other.token, ws.body.id);
      const list = await apiCreateList(t, other.token, board.id);
      await apiCreateCard(t, other.token, list.id, { title: 'Shared word elsewhere' });

      expect(titles(await search('q=shared'))).toEqual(['Shared word']);
      expect(titles(await search(`boardId=${board.id}`))).toEqual([]);
      const mine = await t.get(url('q=shared', ws.body.id), { token: owner() });
      expectError(mine, 404, ErrorCode.NOT_FOUND);
    });
  });

  describe('text', () => {
    it('matches title or description case-insensitively with board and list names', async () => {
      await card(listA, 'Fix LOGIN bug');
      await card(listB, 'Unrelated', 'the login page is slow');
      await card(listA, 'Other');
      const page = await search('q=login');
      expect(titles(page).sort()).toEqual(['Fix LOGIN bug', 'Unrelated']);
      const first = page.items.find((r) => r.card.title === 'Fix LOGIN bug')!;
      expect(first.board).toEqual({ id: boardA, title: 'Alpha' });
      expect(first.list).toEqual({ id: listA, title: 'Todo' });
      expect(first.card).toMatchObject({ hasDescription: false, assigneeIds: [], labelIds: [] });
    });

    it('treats % _ and \\ literally', async () => {
      await card(listA, '100% done');
      await card(listA, '1000 done');
      await card(listA, 'snake_case');
      await card(listA, 'snakeXcase');
      await card(listA, 'back\\slash');
      expect(titles(await search(`q=${encodeURIComponent('100%')}`))).toEqual(['100% done']);
      expect(titles(await search(`q=${encodeURIComponent('e_c')}`))).toEqual(['snake_case']);
      expect(titles(await search(`q=${encodeURIComponent('k\\s')}`))).toEqual(['back\\slash']);
    });

    it('is not injectable', async () => {
      await card(listA, 'Plain');
      const q = encodeURIComponent("'; DROP TABLE cards; --");
      expect(titles(await search(`q=${q}`))).toEqual([]);
      expect(await t.prisma.card.count()).toBe(1);
    });

    it('validates the query: 400 for short q, bad ids, bad due/completed/limit/cursor', async () => {
      for (const qs of [
        'q=a',
        `q=${'x'.repeat(101)}`,
        'boardId=nope',
        'assigneeId=nope',
        'labelId=nope',
        'due=soon',
        'completed=yes',
        'limit=0',
        'limit=51',
        'cursor=garbage',
      ]) {
        expectError(await t.get(url(qs), { token: owner() }), 400, ErrorCode.VALIDATION_ERROR);
      }
    });
  });

  describe('filters', () => {
    it('filters by board', async () => {
      await card(listA, 'In A');
      await card(listB, 'In B');
      expect(titles(await search(`boardId=${boardB}`))).toEqual(['In B']);
    });

    it('filters by assignee id and by me, and by label', async () => {
      const mine = await card(listA, 'Mine');
      const theirs = await card(listA, 'Theirs');
      await card(listA, 'Nobody');
      const member = fx.members[0]!;
      await t
        .put(`/cards/${mine.id}/assignees/${fx.owner.id}`, undefined, { token: owner() })
        .expect(204);
      await t
        .put(`/cards/${theirs.id}/assignees/${member.id}`, undefined, { token: owner() })
        .expect(204);
      const label = await t.prisma.label.create({
        data: { boardId: boardA, name: 'Bug', color: 'RED' },
      });
      await t
        .put(`/cards/${theirs.id}/labels/${label.id}`, undefined, { token: owner() })
        .expect(204);

      expect(titles(await search('assigneeId=me'))).toEqual(['Mine']);
      expect(titles(await search('assigneeId=me', member.token))).toEqual(['Theirs']);
      expect(titles(await search(`assigneeId=${member.id}`))).toEqual(['Theirs']);
      expect(titles(await search(`labelId=${label.id}`))).toEqual(['Theirs']);
      expect(titles(await search(`labelId=${label.id}&assigneeId=me`))).toEqual([]);
    });

    it('filters by completed', async () => {
      const done = await card(listA, 'Done');
      await card(listA, 'Open');
      await t.patch(`/cards/${done.id}`, { completed: true }, { token: owner() }).expect(200);
      expect(titles(await search('completed=true'))).toEqual(['Done']);
      expect(titles(await search('completed=false'))).toEqual(['Open']);
    });

    it('implements due=overdue|next24h|next7d|none (spec 8.8)', async () => {
      const day = 24 * 60 * 60 * 1000;
      const at = (ms: number) => new Date(Date.now() + ms).toISOString();
      const mk = async (title: string, dueAt: string | null, completed = false) => {
        const created = await card(listA, title);
        await t
          .patch(
            `/cards/${created.id}`,
            { ...(dueAt && { dueAt }), ...(completed && { completed }) },
            { token: owner() },
          )
          .expect(200);
      };
      await mk('late', at(-2 * day));
      await mk('late but done', at(-2 * day), true);
      await mk('soon', at(day / 2));
      await mk('this week', at(3 * day));
      await mk('far', at(30 * day));
      await mk('undated', null);

      expect(titles(await search('due=overdue'))).toEqual(['late']);
      expect(titles(await search('due=next24h'))).toEqual(['soon']);
      expect(titles(await search('due=next7d')).sort()).toEqual(['soon', 'this week']);
      expect(titles(await search('due=none'))).toEqual(['undated']);
    });

    it('combines text and filters with AND', async () => {
      await card(listA, 'Alpha one');
      await card(listB, 'Alpha two');
      expect(titles(await search(`q=alpha&boardId=${boardA}`))).toEqual(['Alpha one']);
    });
  });

  describe('order and pagination', () => {
    it('orders by updatedAt descending and pages through everything exactly once', async () => {
      const created: CardSummaryDto[] = [];
      for (let i = 0; i < 5; i += 1) {
        created.push(await card(i % 2 ? listA : listB, `Card ${i}`));
      }
      // Two cards share the same updatedAt: the id breaks the tie, in descending order.
      const base = Date.parse('2026-01-01T00:00:00.000Z');
      await setUpdatedAt(created[0]!.id, new Date(base + 1000).toISOString());
      await setUpdatedAt(created[1]!.id, new Date(base + 4000).toISOString());
      await setUpdatedAt(created[2]!.id, new Date(base + 3000).toISOString());
      await setUpdatedAt(created[3]!.id, new Date(base + 3000).toISOString());
      await setUpdatedAt(created[4]!.id, new Date(base + 2000).toISOString());

      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const qs: string = `limit=2${cursor ? `&cursor=${cursor}` : ''}`;
        const page = await search(qs);
        seen.push(...page.items.map((r) => r.card.id));
        cursor = page.nextCursor;
        pages += 1;
      } while (cursor);

      const tied = [created[2]!.id, created[3]!.id].sort().reverse();
      expect(seen).toEqual([created[1]!.id, ...tied, created[4]!.id, created[0]!.id]);
      expect(pages).toBe(3);
    });

    it('defaults to 20 per page with a next cursor', async () => {
      for (let i = 0; i < 21; i += 1) {
        await card(listA, `Bulk ${i}`);
      }
      const page = await search();
      expect(page.items).toHaveLength(20);
      expect(page.nextCursor).not.toBeNull();
      expect(await search(`cursor=${page.nextCursor}`)).toMatchObject({ nextCursor: null });
    });
  });

  describe('updatedAt bump on assignee/label changes (WP 2.6)', () => {
    it('moves the card to the top of the results and the response carries the new updatedAt', async () => {
      const older = await card(listA, 'Older');
      const newer = await card(listA, 'Newer');
      await setUpdatedAt(older.id, '2026-01-01T00:00:00.000Z');
      await setUpdatedAt(newer.id, '2026-01-02T00:00:00.000Z');
      expect(titles(await search())).toEqual(['Newer', 'Older']);

      await t
        .put(`/cards/${older.id}/assignees/${fx.members[0]!.id}`, undefined, { token: owner() })
        .expect(204);
      const page = await search();
      expect(titles(page)).toEqual(['Older', 'Newer']);
      expect(Date.parse(page.items[0]!.card.updatedAt)).toBeGreaterThan(Date.parse('2026-01-02'));

      const label = await t.prisma.label.create({
        data: { boardId: boardA, name: 'L', color: 'BLUE' },
      });
      await setUpdatedAt(older.id, '2026-01-01T00:00:00.000Z');
      await t
        .put(`/cards/${newer.id}/labels/${label.id}`, undefined, { token: owner() })
        .expect(204);
      expect(titles(await search())[0]).toBe('Newer');
    });

    it('does not touch updatedAt on an idempotent no-op', async () => {
      const created = await card(listA, 'Stable');
      await t
        .put(`/cards/${created.id}/assignees/${fx.members[0]!.id}`, undefined, { token: owner() })
        .expect(204);
      const before = await t.prisma.card.findUniqueOrThrow({ where: { id: created.id } });
      await t
        .put(`/cards/${created.id}/assignees/${fx.members[0]!.id}`, undefined, { token: owner() })
        .expect(204);
      const after = await t.prisma.card.findUniqueOrThrow({ where: { id: created.id } });
      expect(after.updatedAt).toEqual(before.updatedAt);
    });
  });
});
