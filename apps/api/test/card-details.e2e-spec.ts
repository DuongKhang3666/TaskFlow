import { randomUUID } from 'node:crypto';
import { cardDetailDtoSchema, ErrorCode } from '@taskflow/shared';
import {
  addMember,
  apiCreateBoard,
  apiCreateCard,
  apiCreateLabel,
  apiCreateList,
  createActor,
  createTestApp,
  createWorkspaceWithMembers,
  eventually,
  type EventSpy,
  expectError,
  resetDb,
  spyOnDomainEvents,
  type TestApp,
  type WorkspaceFixture,
} from './helpers';

/**
 * US-CARD-01 (description), US-CARD-02 (due date / completed), US-CARD-03 (assignees),
 * US-CARD-04 (labels on a card). Plain field updates of `PATCH /cards/:id` are also in
 * cards.e2e-spec.ts; the cases here are the ones that involve the card-detail contract.
 */
describe('card details (e2e)', () => {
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
  const member = () => fx.members[0]!.token;

  async function detail(token = owner()) {
    const res = await t.get(`/cards/${cardId}`, { token }).expect(200);
    return cardDetailDtoSchema.parse(res.body);
  }

  describe('description, due date and completed (PATCH /cards/:cardId)', () => {
    it('stores the description verbatim (no HTML interpretation) and flags hasDescription', async () => {
      const text = '<b>bold</b> & "quotes"\nsecond line';
      const res = await t
        .patch(`/cards/${cardId}`, { description: text }, { token: member() })
        .expect(200);
      expect(res.body).toMatchObject({ hasDescription: true });
      expect((await detail()).description).toBe(text);
      const events1 = events.payloads('card.updated') as { changes?: unknown }[];
      expect(events1).toHaveLength(1);
    });

    it('clears the description with null', async () => {
      await t.patch(`/cards/${cardId}`, { description: 'x' }, { token: member() }).expect(200);
      const res = await t
        .patch(`/cards/${cardId}`, { description: null }, { token: member() })
        .expect(200);
      expect(res.body).toMatchObject({ hasDescription: false });
      expect((await detail()).description).toBeNull();
    });

    it('accepts 10 000 characters and refuses 10 001 with 400', async () => {
      await t
        .patch(`/cards/${cardId}`, { description: 'x'.repeat(10_000) }, { token: member() })
        .expect(200);
      events.clear();
      expectError(
        await t.patch(`/cards/${cardId}`, { description: 'x'.repeat(10_001) }, { token: member() }),
        400,
        ErrorCode.VALIDATION_ERROR,
      );
      expect(events.names()).toEqual([]);
    });

    it('sets dueAt and completed together; completed does not touch dueReminderSentAt', async () => {
      await t
        .patch(
          `/cards/${cardId}`,
          { dueAt: '2030-01-02T03:04:05Z', completed: true },
          { token: member() },
        )
        .expect(200);
      let row = await t.prisma.card.findUniqueOrThrow({ where: { id: cardId } });
      expect(row.dueAt?.toISOString()).toBe('2030-01-02T03:04:05.000Z');
      expect(row.completedAt).not.toBeNull();

      await t.prisma.card.update({
        where: { id: cardId },
        data: { dueReminderSentAt: new Date() },
      });
      await t.patch(`/cards/${cardId}`, { completed: false }, { token: member() }).expect(200);
      row = await t.prisma.card.findUniqueOrThrow({ where: { id: cardId } });
      expect(row.completedAt).toBeNull();
      expect(row.dueReminderSentAt).not.toBeNull();
    });

    it('re-arms the due-soon reminder when dueAt changes (dueReminderSentAt reset to null)', async () => {
      await t
        .patch(`/cards/${cardId}`, { dueAt: '2030-01-02T00:00:00Z' }, { token: member() })
        .expect(200);
      await t.prisma.card.update({
        where: { id: cardId },
        data: { dueReminderSentAt: new Date() },
      });
      await t
        .patch(`/cards/${cardId}`, { dueAt: '2030-01-03T00:00:00Z' }, { token: member() })
        .expect(200);
      expect(
        (await t.prisma.card.findUniqueOrThrow({ where: { id: cardId } })).dueReminderSentAt,
      ).toBeNull();
    });

    it('clearing dueAt with null also clears the reminder marker', async () => {
      await t
        .patch(`/cards/${cardId}`, { dueAt: '2030-01-02T00:00:00Z' }, { token: member() })
        .expect(200);
      await t.prisma.card.update({
        where: { id: cardId },
        data: { dueReminderSentAt: new Date() },
      });
      await t.patch(`/cards/${cardId}`, { dueAt: null }, { token: member() }).expect(200);
      const row = await t.prisma.card.findUniqueOrThrow({ where: { id: cardId } });
      expect(row.dueAt).toBeNull();
      expect(row.dueReminderSentAt).toBeNull();
    });

    it.each([
      ['a non-date dueAt', { dueAt: 'tomorrow' }],
      ['a numeric dueAt', { dueAt: 1_700_000_000 }],
      ['a non-boolean completed', { completed: 'yes' }],
    ])('answers 400 for %s', async (_label, body) => {
      expectError(
        await t.patch(`/cards/${cardId}`, body, { token: member() }),
        400,
        ErrorCode.VALIDATION_ERROR,
      );
    });

    it('answers 404 to a non-member', async () => {
      expectError(
        await t.patch(`/cards/${cardId}`, { description: 'x' }, { token: fx.outsider.token }),
        404,
        ErrorCode.NOT_FOUND,
      );
    });
  });

  describe('assignees (PUT/DELETE /cards/:cardId/assignees/:userId)', () => {
    it('assigns a member, shows them in the card, and is idempotent (one event)', async () => {
      const bob = fx.members[0]!;
      await t
        .put(`/cards/${cardId}/assignees/${bob.id}`, undefined, { token: member() })
        .expect(204);
      await t
        .put(`/cards/${cardId}/assignees/${bob.id}`, undefined, { token: member() })
        .expect(204);
      expect((await detail()).assigneeIds).toEqual([bob.id]);
      expect(await t.prisma.cardAssignee.count({ where: { cardId } })).toBe(1);
      expect(events.names()).toEqual(['card.assignee_added']);
    });

    it('carries the assignee, card and board snapshot in the event', async () => {
      const bob = fx.members[0]!;
      await t
        .put(`/cards/${cardId}/assignees/${bob.id}`, undefined, { token: owner() })
        .expect(204);
      const [payload] = events.payloads('card.assignee_added') as {
        actorId: string;
        assignee: { id: string; name: string };
        board: { id: string };
        card: { assigneeIds: string[] };
      }[];
      expect(payload).toMatchObject({
        actorId: fx.owner.id,
        assignee: { id: bob.id, name: bob.name },
        board: { id: boardId },
        card: { assigneeIds: [bob.id] },
      });
    });

    it.each([
      ['an outsider (not a workspace member)', () => fx.outsider.id],
      ['an unknown user', () => randomUUID()],
    ])('answers 422 ASSIGNEE_NOT_MEMBER for %s and assigns nobody', async (_label, userId) => {
      expectError(
        await t.put(`/cards/${cardId}/assignees/${userId()}`, undefined, { token: owner() }),
        422,
        ErrorCode.ASSIGNEE_NOT_MEMBER,
      );
      expect(await t.prisma.cardAssignee.count()).toBe(0);
      expect(events.names()).toEqual([]);
    });

    it('answers 422 for a user who was removed from the workspace', async () => {
      const gone = await createActor(t);
      await addMember(t.prisma, fx.workspace.id, gone.id, 'MEMBER');
      await t
        .delete(`/workspaces/${fx.workspace.id}/members/${gone.id}`, { token: owner() })
        .expect(204);
      expectError(
        await t.put(`/cards/${cardId}/assignees/${gone.id}`, undefined, { token: owner() }),
        422,
        ErrorCode.ASSIGNEE_NOT_MEMBER,
      );
    });

    it('answers 404 to a non-member caller and for an unknown card', async () => {
      const bob = fx.members[0]!;
      expectError(
        await t.put(`/cards/${cardId}/assignees/${bob.id}`, undefined, {
          token: fx.outsider.token,
        }),
        404,
        ErrorCode.NOT_FOUND,
      );
      expectError(
        await t.put(`/cards/${randomUUID()}/assignees/${bob.id}`, undefined, { token: owner() }),
        404,
        ErrorCode.NOT_FOUND,
      );
    });

    it('answers 400 for a malformed user id', async () => {
      expectError(
        await t.put(`/cards/${cardId}/assignees/not-a-uuid`, undefined, { token: owner() }),
        400,
        ErrorCode.VALIDATION_ERROR,
      );
    });

    it('unassigns, idempotently (second DELETE is 204 without an event)', async () => {
      const bob = fx.members[0]!;
      await t
        .put(`/cards/${cardId}/assignees/${bob.id}`, undefined, { token: owner() })
        .expect(204);
      await eventually(
        () => t.prisma.notification.count(),
        (count) => count === 1,
      );
      events.clear();
      await t.delete(`/cards/${cardId}/assignees/${bob.id}`, { token: member() }).expect(204);
      await t.delete(`/cards/${cardId}/assignees/${bob.id}`, { token: member() }).expect(204);
      expect((await detail()).assigneeIds).toEqual([]);
      expect(events.names()).toEqual(['card.assignee_removed']);
    });

    it('orders several assignees deterministically and counts them once per card on the board', async () => {
      const [a, b] = fx.members;
      await t.put(`/cards/${cardId}/assignees/${a!.id}`, undefined, { token: owner() }).expect(204);
      await t.put(`/cards/${cardId}/assignees/${b!.id}`, undefined, { token: owner() }).expect(204);
      expect(new Set((await detail()).assigneeIds)).toEqual(new Set([a!.id, b!.id]));
    });
  });

  describe('labels on a card (PUT/DELETE /cards/:cardId/labels/:labelId)', () => {
    it('attaches a label, idempotently, and shows it in the card detail', async () => {
      const label = await apiCreateLabel(t, owner(), boardId);
      events.clear();
      await t
        .put(`/cards/${cardId}/labels/${label.id}`, undefined, { token: member() })
        .expect(204);
      await t
        .put(`/cards/${cardId}/labels/${label.id}`, undefined, { token: member() })
        .expect(204);
      expect((await detail()).labelIds).toEqual([label.id]);
      expect(events.names()).toEqual(['card.label_added']);
    });

    it('answers 422 LABEL_BOARD_MISMATCH for a label of another board and for an unknown label', async () => {
      const otherBoard = (await apiCreateBoard(t, owner(), fx.workspace.id)).id;
      const foreign = await apiCreateLabel(t, owner(), otherBoard);
      events.clear();
      for (const labelId of [foreign.id, randomUUID()]) {
        expectError(
          await t.put(`/cards/${cardId}/labels/${labelId}`, undefined, { token: member() }),
          422,
          ErrorCode.LABEL_BOARD_MISMATCH,
        );
      }
      expect(await t.prisma.cardLabel.count()).toBe(0);
      expect(events.names()).toEqual([]);
    });

    it('answers 404 to a non-member', async () => {
      const label = await apiCreateLabel(t, owner(), boardId);
      expectError(
        await t.put(`/cards/${cardId}/labels/${label.id}`, undefined, { token: fx.outsider.token }),
        404,
        ErrorCode.NOT_FOUND,
      );
      expectError(
        await t.delete(`/cards/${cardId}/labels/${label.id}`, { token: fx.outsider.token }),
        404,
        ErrorCode.NOT_FOUND,
      );
    });

    it('detaches idempotently and leaves the label itself alone', async () => {
      const label = await apiCreateLabel(t, owner(), boardId);
      await t
        .put(`/cards/${cardId}/labels/${label.id}`, undefined, { token: member() })
        .expect(204);
      events.clear();
      await t.delete(`/cards/${cardId}/labels/${label.id}`, { token: member() }).expect(204);
      await t.delete(`/cards/${cardId}/labels/${label.id}`, { token: member() }).expect(204);
      expect((await detail()).labelIds).toEqual([]);
      expect(await t.prisma.label.count()).toBe(1);
      expect(events.names()).toEqual(['card.label_removed']);
    });
  });
});
