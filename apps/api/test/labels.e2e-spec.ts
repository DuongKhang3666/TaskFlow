import { randomUUID } from 'node:crypto';
import { ErrorCode, labelDtoSchema } from '@taskflow/shared';
import {
  apiCreateBoard,
  apiCreateCard,
  apiCreateLabel,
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

/** US-CARD-04 (labels); routes `POST /boards/:id/labels`, `PATCH|DELETE /labels/:id` of spec 8.7. */
describe('labels (e2e)', () => {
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
    fx = await createWorkspaceWithMembers(t);
    boardId = (await apiCreateBoard(t, fx.owner.token, fx.workspace.id)).id;
    const listId = (await apiCreateList(t, fx.owner.token, boardId)).id;
    cardId = (await apiCreateCard(t, fx.owner.token, listId)).id;
    events.clear();
  });

  const owner = () => fx.owner.token;
  const admin = () => fx.admins[0]!.token;
  const member = () => fx.members[0]!.token;

  describe('POST /boards/:boardId/labels', () => {
    it.each([
      ['OWNER', owner],
      ['ADMIN', admin],
      ['MEMBER', member],
    ])('lets a %s create a label (label:write is open to every member)', async (_role, token) => {
      const res = await t
        .post(`/boards/${boardId}/labels`, { name: 'Bug', color: 'RED' }, { token: token() })
        .expect(201);
      const label = labelDtoSchema.parse(res.body);
      expect(label).toEqual({ id: label.id, boardId, name: 'Bug', color: 'RED' });
      expect(events.names()).toEqual(['label.created']);
    });

    it('accepts an empty name (a colour-only label) and trims the name', async () => {
      const bare = await t.post(
        `/boards/${boardId}/labels`,
        { color: 'BLUE' },
        { token: member() },
      );
      expect(bare.status).toBe(201);
      expect((bare.body as { name: string }).name).toBe('');
      const trimmed = await t
        .post(
          `/boards/${boardId}/labels`,
          { name: '  Spaced  ', color: 'GREEN' },
          { token: member() },
        )
        .expect(201);
      expect((trimmed.body as { name: string }).name).toBe('Spaced');
    });

    it.each([
      ['an unknown colour', { name: 'x', color: 'NOPE' }],
      ['a missing colour', { name: 'x' }],
      ['a name of 51 characters', { name: 'x'.repeat(51), color: 'RED' }],
    ])('answers 400 VALIDATION_ERROR for %s and creates nothing', async (_label, body) => {
      expectError(
        await t.post(`/boards/${boardId}/labels`, body, { token: member() }),
        400,
        ErrorCode.VALIDATION_ERROR,
      );
      expect(await t.prisma.label.count()).toBe(0);
      expect(events.names()).toEqual([]);
    });

    it('ignores a boardId smuggled in the body: the label belongs to the board of the URL', async () => {
      const other = (await apiCreateBoard(t, owner(), fx.workspace.id)).id;
      const res = await t
        .post(
          `/boards/${boardId}/labels`,
          { name: 'x', color: 'RED', boardId: other },
          { token: owner() },
        )
        .expect(201);
      expect((res.body as { boardId: string }).boardId).toBe(boardId);
    });

    it('answers 404 to a non-member and for an unknown board', async () => {
      expectError(
        await t.post(
          `/boards/${boardId}/labels`,
          { name: 'x', color: 'RED' },
          { token: fx.outsider.token },
        ),
        404,
        ErrorCode.NOT_FOUND,
      );
      expectError(
        await t.post(
          `/boards/${randomUUID()}/labels`,
          { name: 'x', color: 'RED' },
          { token: owner() },
        ),
        404,
        ErrorCode.NOT_FOUND,
      );
      expect(await t.prisma.label.count()).toBe(0);
    });

    it('shows the label in the board detail', async () => {
      const label = await apiCreateLabel(t, member(), boardId, { name: 'Urgent', color: 'ORANGE' });
      expect((await apiGetBoard(t, member(), boardId)).labels).toEqual([label]);
    });
  });

  describe('PATCH /labels/:labelId', () => {
    it('renames and recolours, emitting label.updated once', async () => {
      const label = await apiCreateLabel(t, member(), boardId, { name: 'Bug', color: 'RED' });
      events.clear();
      const res = await t
        .patch(`/labels/${label.id}`, { name: 'Defect', color: 'PURPLE' }, { token: member() })
        .expect(200);
      expect(res.body).toEqual({ id: label.id, boardId, name: 'Defect', color: 'PURPLE' });
      expect(events.names()).toEqual(['label.updated']);
    });

    it('writes and emits nothing when nothing really changes', async () => {
      const label = await apiCreateLabel(t, member(), boardId, { name: 'Bug', color: 'RED' });
      events.clear();
      await t
        .patch(`/labels/${label.id}`, { name: 'Bug', color: 'RED' }, { token: member() })
        .expect(200);
      expect(events.names()).toEqual([]);
    });

    it('answers 400 for an unknown colour and 404 for outsiders / unknown labels', async () => {
      const label = await apiCreateLabel(t, owner(), boardId);
      expectError(
        await t.patch(`/labels/${label.id}`, { color: 'NOPE' }, { token: owner() }),
        400,
        ErrorCode.VALIDATION_ERROR,
      );
      expectError(
        await t.patch(`/labels/${label.id}`, { name: 'x' }, { token: fx.outsider.token }),
        404,
        ErrorCode.NOT_FOUND,
      );
      expectError(
        await t.patch(`/labels/${randomUUID()}`, { name: 'x' }, { token: owner() }),
        404,
        ErrorCode.NOT_FOUND,
      );
    });
  });

  describe('DELETE /labels/:labelId', () => {
    it('is 403 FORBIDDEN for a MEMBER (label:delete) and keeps the label', async () => {
      const label = await apiCreateLabel(t, owner(), boardId);
      events.clear();
      expectError(
        await t.delete(`/labels/${label.id}`, { token: member() }),
        403,
        ErrorCode.FORBIDDEN,
      );
      expect(await t.prisma.label.count()).toBe(1);
      expect(events.names()).toEqual([]);
    });

    it.each([
      ['OWNER', owner],
      ['ADMIN', admin],
    ])('lets an %s delete it; the label leaves every card', async (_role, token) => {
      const label = await apiCreateLabel(t, owner(), boardId);
      await t
        .put(`/cards/${cardId}/labels/${label.id}`, undefined, { token: member() })
        .expect(204);
      events.clear();
      await t.delete(`/labels/${label.id}`, { token: token() }).expect(204);
      expect(await t.prisma.cardLabel.count({ where: { cardId } })).toBe(0);
      expect(events.names()).toEqual(['label.deleted']);
      expect((await t.get(`/cards/${cardId}`, { token: member() }).expect(200)).body).toMatchObject(
        {
          labelIds: [],
        },
      );
    });

    it('answers 404 the second time and to outsiders', async () => {
      const label = await apiCreateLabel(t, owner(), boardId);
      expectError(
        await t.delete(`/labels/${label.id}`, { token: fx.outsider.token }),
        404,
        ErrorCode.NOT_FOUND,
      );
      await t.delete(`/labels/${label.id}`, { token: owner() }).expect(204);
      expectError(
        await t.delete(`/labels/${label.id}`, { token: owner() }),
        404,
        ErrorCode.NOT_FOUND,
      );
    });

    it('deleting a board removes its labels', async () => {
      await apiCreateLabel(t, owner(), boardId);
      await t.delete(`/boards/${boardId}`, { token: owner() }).expect(204);
      expect(await t.prisma.label.count()).toBe(0);
    });
  });
});
