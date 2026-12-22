import { randomUUID } from 'node:crypto';
import { type CommentDto, commentDtoSchema, ErrorCode, type Paginated } from '@taskflow/shared';
import {
  apiCreateBoard,
  apiCreateCard,
  apiCreateList,
  createTestApp,
  createWorkspaceWithMembers,
  type EventSpy,
  expectError,
  resetDb,
  spyOnDomainEvents,
  type TestApp,
  type WorkspaceFixture,
} from './helpers';

/** US-CARD-05; routes of spec 8.8. */
describe('comments (e2e)', () => {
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
    fx = await createWorkspaceWithMembers(t, { members: 2 });
    boardId = (await apiCreateBoard(t, fx.owner.token, fx.workspace.id)).id;
    const listId = (await apiCreateList(t, fx.owner.token, boardId)).id;
    cardId = (await apiCreateCard(t, fx.owner.token, listId)).id;
    events.clear();
  });

  const owner = () => fx.owner.token;
  const admin = () => fx.admins[0]!.token;
  const member = () => fx.members[0]!.token;
  const otherMember = () => fx.members[1]!.token;

  async function comment(token: string, body: string, id?: string): Promise<CommentDto> {
    const res = await t
      .post(`/cards/${cardId}/comments`, { body, ...(id ? { id } : {}) }, { token })
      .expect(201);
    return commentDtoSchema.parse(res.body);
  }

  /** Event names without the asynchronous `notification.created` side effect of a comment. */
  const commentEvents = () => events.names().filter((name) => name.startsWith('comment.'));

  async function page(query = '', token = member()): Promise<Paginated<CommentDto>> {
    const res = await t.get(`/cards/${cardId}/comments${query}`, { token }).expect(200);
    return res.body as Paginated<CommentDto>;
  }

  describe('POST /cards/:cardId/comments', () => {
    it.each([
      ['OWNER', owner],
      ['ADMIN', admin],
      ['MEMBER', member],
    ])('lets a %s comment; the author is always the caller', async (_role, token) => {
      const created = await comment(token(), '  Looks good  ');
      expect(created.body).toBe('Looks good');
      expect(created.cardId).toBe(cardId);
      expect(created.createdAt).toBe(created.updatedAt);
      expect(commentEvents()).toEqual(['comment.created']);
    });

    it('takes the author from the session, never from the body', async () => {
      const res = await t
        .post(
          `/cards/${cardId}/comments`,
          { body: 'hi', authorId: fx.owner.id },
          { token: member() },
        )
        .expect(201);
      expect((res.body as CommentDto).author.id).toBe(fx.members[0]!.id);
    });

    it('uses the client-generated id (optimistic UI)', async () => {
      const id = randomUUID();
      expect((await comment(member(), 'a', id)).id).toBe(id);
    });

    it('answers 409 ID_ALREADY_EXISTS for a duplicate id and emits nothing', async () => {
      const id = randomUUID();
      await comment(member(), 'first', id);
      events.clear();
      expectError(
        await t.post(`/cards/${cardId}/comments`, { id, body: 'second' }, { token: otherMember() }),
        409,
        ErrorCode.ID_ALREADY_EXISTS,
      );
      expect(await t.prisma.comment.count()).toBe(1);
      expect(commentEvents()).toEqual([]);
    });

    it.each([
      ['an empty body', { body: '' }],
      ['a blank body', { body: '   ' }],
      ['a body of 5001 characters', { body: 'x'.repeat(5001) }],
      ['a missing body', {}],
      ['a non-uuid id', { id: 'nope', body: 'x' }],
    ])('answers 400 VALIDATION_ERROR for %s', async (_label, body) => {
      expectError(
        await t.post(`/cards/${cardId}/comments`, body, { token: member() }),
        400,
        ErrorCode.VALIDATION_ERROR,
      );
      expect(await t.prisma.comment.count()).toBe(0);
    });

    it('accepts a body of exactly 5000 characters', async () => {
      expect((await comment(member(), 'x'.repeat(5000))).body).toHaveLength(5000);
    });

    it('stores markup as plain text (the client escapes on render)', async () => {
      const text = '<script>alert(1)</script>';
      expect((await comment(member(), text)).body).toBe(text);
    });

    it('answers 404 to a non-member and for an unknown card; creates nothing', async () => {
      expectError(
        await t.post(`/cards/${cardId}/comments`, { body: 'x' }, { token: fx.outsider.token }),
        404,
        ErrorCode.NOT_FOUND,
      );
      expectError(
        await t.post(`/cards/${randomUUID()}/comments`, { body: 'x' }, { token: owner() }),
        404,
        ErrorCode.NOT_FOUND,
      );
      expect(await t.prisma.comment.count()).toBe(0);
    });

    it('increments the commentCount of the card on the board', async () => {
      await comment(member(), 'a');
      await comment(owner(), 'b');
      const res = await t.get(`/cards/${cardId}`, { token: owner() }).expect(200);
      expect((res.body as { commentCount: number }).commentCount).toBe(2);
    });
  });

  describe('mentions (US-CARD-07)', () => {
    const memberId = () => fx.members[0]!.id;
    const otherId = () => fx.members[1]!.id;
    const adminId = () => fx.admins[0]!.id;

    const ids = (dto: CommentDto) => dto.mentions.map((user) => user.id).sort();

    async function post(body: string, mentionedUserIds: string[]): Promise<CommentDto> {
      const res = await t
        .post(`/cards/${cardId}/comments`, { body, mentionedUserIds }, { token: member() })
        .expect(201);
      return commentDtoSchema.parse(res.body);
    }

    async function edit(commentId: string, payload: object): Promise<CommentDto> {
      const res = await t.patch(`/comments/${commentId}`, payload, { token: member() }).expect(200);
      return commentDtoSchema.parse(res.body);
    }

    const addedMentions = () =>
      events
        .payloads('comment.updated')
        .map((payload) => (payload as { addedMentionIds: string[] }).addedMentionIds);

    it('stores each mentioned member once and returns them on every read', async () => {
      const created = await post('@Member 2 look', [otherId(), otherId().toUpperCase()]);
      expect(created.mentions).toEqual([{ id: otherId(), name: 'Member 2', avatarUrl: null }]);
      expect((await page()).items[0]!.mentions).toEqual(created.mentions);
    });

    it('answers 422 TARGET_NOT_MEMBER for an outsider and saves nothing', async () => {
      for (const stranger of [fx.outsider.id, randomUUID()]) {
        expectError(
          await t.post(
            `/cards/${cardId}/comments`,
            { body: 'hi', mentionedUserIds: [otherId(), stranger] },
            { token: member() },
          ),
          422,
          ErrorCode.TARGET_NOT_MEMBER,
        );
      }
      expect(await t.prisma.comment.count()).toBe(0);
      expect(commentEvents()).toEqual([]);
    });

    it('answers 400 for more than 20 mentions or a malformed id', async () => {
      for (const mentionedUserIds of [Array.from({ length: 21 }, () => randomUUID()), ['nope']]) {
        expectError(
          await t.post(
            `/cards/${cardId}/comments`,
            { body: 'hi', mentionedUserIds },
            { token: member() },
          ),
          400,
          ErrorCode.VALIDATION_ERROR,
        );
      }
    });

    it('reports only new people on edit, and keeps mentions when the field is missing', async () => {
      const created = await post('hi', [otherId()]);
      events.clear();

      expect(ids(await edit(created.id, { body: 'hi again' }))).toEqual([otherId()]);
      const both = await edit(created.id, {
        body: 'hi both',
        mentionedUserIds: [otherId(), adminId()],
      });
      expect(ids(both)).toEqual([otherId(), adminId()].sort());
      const swapped = await edit(created.id, {
        body: 'hi both',
        mentionedUserIds: [adminId(), memberId()],
      });
      expect(ids(swapped)).toEqual([adminId(), memberId()].sort());
      expect(ids(await edit(created.id, { body: 'nobody', mentionedUserIds: [] }))).toEqual([]);

      expect(addedMentions()).toEqual([[], [adminId()], [memberId()], []]);
      expect(await t.prisma.commentMention.count()).toBe(0);
    });

    it('keeps the mention of someone who left, but does not let them be added again', async () => {
      const created = await post('hi @Member 2', [otherId()]);
      await t.prisma.workspaceMember.deleteMany({ where: { userId: otherId() } });
      events.clear();

      const edited = await edit(created.id, {
        body: 'hello @Member 2',
        mentionedUserIds: [otherId()],
      });
      expect(ids(edited)).toEqual([otherId()]);
      expect(addedMentions()).toEqual([[]]);

      await edit(created.id, { body: 'hello', mentionedUserIds: [] });
      expectError(
        await t.patch(
          `/comments/${created.id}`,
          { body: 'again', mentionedUserIds: [otherId()] },
          { token: member() },
        ),
        422,
        ErrorCode.TARGET_NOT_MEMBER,
      );
    });

    it('is a no-op for the same body and mentions, 422 for a non-member on edit', async () => {
      const created = await post('same', [otherId()]);
      events.clear();
      await edit(created.id, { body: 'same', mentionedUserIds: [otherId()] });
      expect(commentEvents()).toEqual([]);

      expectError(
        await t.patch(
          `/comments/${created.id}`,
          { body: 'changed', mentionedUserIds: [fx.outsider.id] },
          { token: member() },
        ),
        422,
        ErrorCode.TARGET_NOT_MEMBER,
      );
      expect((await page()).items[0]).toMatchObject({ body: 'same' });
    });

    it('drops the mention rows with the comment', async () => {
      const created = await post('bye', [otherId()]);
      await t.delete(`/comments/${created.id}`, { token: member() }).expect(204);
      expect(await t.prisma.commentMention.count()).toBe(0);
    });
  });

  describe('GET /cards/:cardId/comments (cursor pagination, US-CARD-05 AC2)', () => {
    it('pages 45 comments as 20 / 20 / 5 without duplicates or gaps, newest first', async () => {
      const authors = [owner, member, admin];
      const createdIds: string[] = [];
      for (let i = 0; i < 45; i += 1) {
        createdIds.push((await comment(authors[i % 3]!(), `comment ${i}`)).id);
      }

      const first = await page();
      const second = await page(`?cursor=${first.nextCursor}`);
      const third = await page(`?cursor=${second.nextCursor}`);
      expect([first.items.length, second.items.length, third.items.length]).toEqual([20, 20, 5]);
      expect(first.nextCursor).not.toBeNull();
      expect(second.nextCursor).not.toBeNull();
      expect(third.nextCursor).toBeNull();

      const seen = [...first.items, ...second.items, ...third.items];
      expect(new Set(seen.map((c) => c.id)).size).toBe(45);
      expect(new Set(seen.map((c) => c.id))).toEqual(new Set(createdIds));

      // Newest first by (createdAt desc, id desc): the order is checked against the same sort key,
      // so comments created within one millisecond cannot make the assertion flaky.
      const expected = [...seen].sort((a, b) =>
        a.createdAt === b.createdAt ? (a.id < b.id ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1,
      );
      expect(seen.map((c) => c.id)).toEqual(expected.map((c) => c.id));
    });

    it('does not skip or repeat comments that share the same createdAt', async () => {
      const at = new Date('2030-01-01T00:00:00.000Z');
      await t.prisma.comment.createMany({
        data: Array.from({ length: 25 }, (_v, i) => ({
          cardId,
          authorId: fx.owner.id,
          body: `same instant ${i}`,
          createdAt: at,
        })),
      });
      const first = await page('?limit=10');
      const second = await page(`?limit=10&cursor=${first.nextCursor}`);
      const third = await page(`?limit=10&cursor=${second.nextCursor}`);
      const ids = [...first.items, ...second.items, ...third.items].map((c) => c.id);
      expect(ids).toHaveLength(25);
      expect(new Set(ids).size).toBe(25);
      expect(third.nextCursor).toBeNull();
      expect(ids).toEqual([...ids].sort().reverse());
    });

    it('returns an empty page for a card without comments', async () => {
      expect(await page()).toEqual({ items: [], nextCursor: null });
    });

    it.each([
      ['a garbage cursor', '?cursor=bad'],
      ['limit 0', '?limit=0'],
      ['limit 51', '?limit=51'],
      ['a non-numeric limit', '?limit=abc'],
    ])('answers 400 VALIDATION_ERROR for %s', async (_label, query) => {
      expectError(
        await t.get(`/cards/${cardId}/comments${query}`, { token: member() }),
        400,
        ErrorCode.VALIDATION_ERROR,
      );
    });

    it('answers 404 to a non-member and for an unknown card', async () => {
      expectError(
        await t.get(`/cards/${cardId}/comments`, { token: fx.outsider.token }),
        404,
        ErrorCode.NOT_FOUND,
      );
      expectError(
        await t.get(`/cards/${randomUUID()}/comments`, { token: owner() }),
        404,
        ErrorCode.NOT_FOUND,
      );
    });
  });

  describe('PATCH /comments/:commentId (author only, whatever the role)', () => {
    it('lets the author edit; updatedAt moves on, createdAt does not', async () => {
      const created = await comment(member(), 'before');
      events.clear();
      const res = await t
        .patch(`/comments/${created.id}`, { body: 'after' }, { token: member() })
        .expect(200);
      const edited = commentDtoSchema.parse(res.body);
      expect(edited.body).toBe('after');
      expect(edited.createdAt).toBe(created.createdAt);
      expect(edited.updatedAt >= created.updatedAt).toBe(true);
      expect(commentEvents()).toEqual(['comment.updated']);
    });

    it.each([
      ['an ADMIN', admin],
      ['the OWNER', owner],
      ['another MEMBER', otherMember],
    ])("answers 403 FORBIDDEN when %s edits somebody else's comment", async (_who, token) => {
      const created = await comment(member(), 'mine');
      events.clear();
      expectError(
        await t.patch(`/comments/${created.id}`, { body: 'hijack' }, { token: token() }),
        403,
        ErrorCode.FORBIDDEN,
      );
      expect((await t.prisma.comment.findUniqueOrThrow({ where: { id: created.id } })).body).toBe(
        'mine',
      );
      expect(commentEvents()).toEqual([]);
    });

    it('is a 200 no-op without event when the body does not change', async () => {
      const created = await comment(member(), 'same');
      events.clear();
      await t.patch(`/comments/${created.id}`, { body: 'same' }, { token: member() }).expect(200);
      expect(commentEvents()).toEqual([]);
    });

    it('answers 400 for an invalid body, 404 to outsiders and for unknown ids', async () => {
      const created = await comment(member(), 'x');
      expectError(
        await t.patch(`/comments/${created.id}`, { body: ' ' }, { token: member() }),
        400,
        ErrorCode.VALIDATION_ERROR,
      );
      expectError(
        await t.patch(`/comments/${created.id}`, { body: 'y' }, { token: fx.outsider.token }),
        404,
        ErrorCode.NOT_FOUND,
      );
      expectError(
        await t.patch(`/comments/${randomUUID()}`, { body: 'y' }, { token: member() }),
        404,
        ErrorCode.NOT_FOUND,
      );
    });
  });

  describe('DELETE /comments/:commentId (OWNER/ADMIN any, MEMBER own)', () => {
    it('lets a MEMBER delete their own comment', async () => {
      const created = await comment(member(), 'x');
      events.clear();
      await t.delete(`/comments/${created.id}`, { token: member() }).expect(204);
      expect(await t.prisma.comment.count()).toBe(0);
      expect(commentEvents()).toEqual(['comment.deleted']);
    });

    it("answers 403 to a MEMBER deleting somebody else's comment", async () => {
      const created = await comment(owner(), 'x');
      events.clear();
      expectError(
        await t.delete(`/comments/${created.id}`, { token: member() }),
        403,
        ErrorCode.FORBIDDEN,
      );
      expect(await t.prisma.comment.count()).toBe(1);
      expect(commentEvents()).toEqual([]);
    });

    it.each([
      ['an ADMIN', admin],
      ['the OWNER', owner],
    ])("lets %s delete a MEMBER's comment", async (_who, token) => {
      const created = await comment(member(), 'x');
      await t.delete(`/comments/${created.id}`, { token: token() }).expect(204);
      expect(await t.prisma.comment.count()).toBe(0);
    });

    it('answers 404 the second time, to outsiders and for a malformed id', async () => {
      const created = await comment(member(), 'x');
      expectError(
        await t.delete(`/comments/${created.id}`, { token: fx.outsider.token }),
        404,
        ErrorCode.NOT_FOUND,
      );
      await t.delete(`/comments/${created.id}`, { token: member() }).expect(204);
      expectError(
        await t.delete(`/comments/${created.id}`, { token: member() }),
        404,
        ErrorCode.NOT_FOUND,
      );
      expectError(
        await t.delete('/comments/not-a-uuid', { token: member() }),
        400,
        ErrorCode.VALIDATION_ERROR,
      );
    });

    it('lowers the commentCount of the card', async () => {
      const a = await comment(member(), 'a');
      await comment(member(), 'b');
      await t.delete(`/comments/${a.id}`, { token: member() }).expect(204);
      const res = await t.get(`/cards/${cardId}`, { token: owner() }).expect(200);
      expect((res.body as { commentCount: number }).commentCount).toBe(1);
    });

    it('comments disappear with their card', async () => {
      await comment(member(), 'a');
      await t.delete(`/cards/${cardId}`, { token: owner() }).expect(204);
      expect(await t.prisma.comment.count()).toBe(0);
    });
  });
});
