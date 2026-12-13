import { randomUUID } from 'node:crypto';
import {
  type AttachmentDto,
  type CommentDto,
  type LabelDto,
  type NotificationDto,
  type SocketEnvelope,
} from '@taskflow/shared';
import request from 'supertest';
import {
  apiCreateBoard,
  apiCreateCard,
  apiCreateLabel,
  apiCreateList,
  CLOUDINARY_TEST_ENV,
  clearEvents,
  closeAllSockets,
  connectSocket,
  createTestApp,
  createWorkspaceWithMembers,
  expectNoEvent,
  type FakeCloudinary,
  fakeCloudinary,
  joinBoard,
  listen,
  pendingEvents,
  resetDb,
  type TestApp,
  type TestSocket,
  waitForEvent,
  type WorkspaceFixture,
} from './helpers';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MUTATION_HEADER = 'X-Client-Mutation-Id';

/**
 * Socket events added in phase 2 (spec 9.4): label:*, comment:*, attachment:*, card:updated for
 * assignee / label links and notification:created in the recipient's user room only.
 * The phase 1 events and the handshake are covered by realtime.e2e-spec.ts.
 */
describe('realtime, phase 2 events (e2e)', () => {
  let t: TestApp;
  let url: string;
  let cloud: FakeCloudinary;
  let fx: WorkspaceFixture;
  let boardId: string;
  let listId: string;
  let cardId: string;
  let ownerSocket: TestSocket;
  let memberSocket: TestSocket;
  let outsiderSocket: TestSocket;
  /** A workspace member who is connected but never joined the board room. */
  let idleAdminSocket: TestSocket;

  beforeAll(async () => {
    t = await createTestApp({ env: CLOUDINARY_TEST_ENV });
    url = await listen(t);
    cloud = fakeCloudinary(t);
  });
  afterAll(async () => {
    closeAllSockets();
    cloud.restore();
    await t.close();
  });
  afterEach(() => closeAllSockets());

  const owner = () => fx.owner.token;
  const member = () => fx.members[0]!.token;
  const asOwner = (mutationId: string) => ({
    token: owner(),
    headers: { [MUTATION_HEADER]: mutationId },
  });

  beforeEach(async () => {
    await resetDb(t.prisma);
    cloud.uploads.length = 0;
    cloud.destroyed.length = 0;
    fx = await createWorkspaceWithMembers(t, { members: 2 });
    boardId = (await apiCreateBoard(t, owner(), fx.workspace.id)).id;
    listId = (await apiCreateList(t, owner(), boardId)).id;
    cardId = (await apiCreateCard(t, owner(), listId, { title: 'Card' })).id;

    ownerSocket = await connectSocket(url, owner());
    memberSocket = await connectSocket(url, member());
    for (const socket of [ownerSocket, memberSocket]) {
      expect(await joinBoard(socket, boardId)).toEqual({ ok: true });
    }
    outsiderSocket = await connectSocket(url, fx.outsider.token);
    idleAdminSocket = await connectSocket(url, fx.admins[0]!.token);
  });

  function expectEnvelope(envelope: SocketEnvelope<unknown>, mutationId: string | null): void {
    expect(envelope.eventId).toMatch(UUID_V4);
    expect(envelope.actorId).toBe(fx.owner.id);
    expect(envelope.clientMutationId).toBe(mutationId);
    expect(envelope.boardId).toBe(boardId);
    expect(new Date(envelope.occurredAt).toISOString()).toBe(envelope.occurredAt);
  }

  /**
   * A successful mutation after a failing one: whatever the failing request broadcast would have
   * arrived first, so receiving only the sentinel proves "no event on failure".
   */
  async function expectOnlySentinel(): Promise<void> {
    for (const socket of [ownerSocket, memberSocket]) {
      clearEvents(socket);
    }
    const label = await apiCreateLabel(t, owner(), boardId, { name: 'Sentinel', color: 'GRAY' });
    for (const socket of [ownerSocket, memberSocket]) {
      const envelope = await waitForEvent<{ label: LabelDto }>(socket, 'label:created');
      expect(envelope.data.label.id).toBe(label.id);
      expect(pendingEvents(socket)).toEqual([]);
    }
  }

  describe('label:created / label:updated / label:deleted', () => {
    it('reaches the board room with the echoed clientMutationId and the DTO / id', async () => {
      const created = randomUUID();
      const res = await t
        .post(`/boards/${boardId}/labels`, { name: 'Bug', color: 'RED' }, asOwner(created))
        .expect(201);
      const label = res.body as LabelDto;
      const createdEvent = await waitForEvent(memberSocket, 'label:created');
      expectEnvelope(createdEvent, created);
      expect(createdEvent.data).toEqual({ label });

      const updated = randomUUID();
      await t.patch(`/labels/${label.id}`, { name: 'Defect' }, asOwner(updated)).expect(200);
      const updatedEvent = await waitForEvent(memberSocket, 'label:updated');
      expectEnvelope(updatedEvent, updated);
      expect(updatedEvent.data).toEqual({ label: { ...label, name: 'Defect' } });

      const deleted = randomUUID();
      await t.delete(`/labels/${label.id}`, asOwner(deleted)).expect(204);
      const deletedEvent = await waitForEvent(memberSocket, 'label:deleted');
      expectEnvelope(deletedEvent, deleted);
      expect(deletedEvent.data).toEqual({ labelId: label.id });
    });

    it('is sent to the actor tabs too, and never to outsiders or sockets outside the room', async () => {
      await apiCreateLabel(t, owner(), boardId);
      await waitForEvent(ownerSocket, 'label:created');
      await waitForEvent(memberSocket, 'label:created');
      await expectNoEvent(outsiderSocket, 150);
      await expectNoEvent(idleAdminSocket, 50);
    });

    it('a no-op rename emits nothing', async () => {
      const label = await apiCreateLabel(t, owner(), boardId, { name: 'Same', color: 'RED' });
      await t.patch(`/labels/${label.id}`, { name: 'Same' }, { token: owner() }).expect(200);
      await expectOnlySentinel();
    });

    it('403 (MEMBER deleting a label), 400 and 404 emit nothing', async () => {
      const label = await apiCreateLabel(t, owner(), boardId);
      await t.delete(`/labels/${label.id}`, { token: member() }).expect(403);
      await t
        .post(`/boards/${boardId}/labels`, { name: 'x', color: 'NOPE' }, { token: owner() })
        .expect(400);
      await t.patch(`/labels/${randomUUID()}`, { name: 'x' }, { token: owner() }).expect(404);
      await expectOnlySentinel();
    });
  });

  describe('comment:created / comment:updated / comment:deleted', () => {
    it('reaches the board room with the DTO, the echoed clientMutationId and the card id', async () => {
      const created = randomUUID();
      const res = await t
        .post(`/cards/${cardId}/comments`, { body: 'First!' }, asOwner(created))
        .expect(201);
      const comment = res.body as CommentDto;
      const createdEvent = await waitForEvent(memberSocket, 'comment:created');
      expectEnvelope(createdEvent, created);
      expect(createdEvent.data).toEqual({ comment });

      const updated = randomUUID();
      await t.patch(`/comments/${comment.id}`, { body: 'Edited' }, asOwner(updated)).expect(200);
      const updatedEvent = await waitForEvent<{ comment: CommentDto }>(
        memberSocket,
        'comment:updated',
      );
      expectEnvelope(updatedEvent, updated);
      expect(updatedEvent.data.comment).toMatchObject({ id: comment.id, cardId, body: 'Edited' });

      const deleted = randomUUID();
      await t.delete(`/comments/${comment.id}`, asOwner(deleted)).expect(204);
      const deletedEvent = await waitForEvent(memberSocket, 'comment:deleted');
      expectEnvelope(deletedEvent, deleted);
      expect(deletedEvent.data).toEqual({ commentId: comment.id, cardId });
    });

    it('an admin deleting a member comment broadcasts with the admin as actor', async () => {
      const comment = (
        await t.post(`/cards/${cardId}/comments`, { body: 'x' }, { token: member() }).expect(201)
      ).body as CommentDto;
      await waitForEvent(ownerSocket, 'comment:created');
      await t.delete(`/comments/${comment.id}`, { token: fx.admins[0]!.token }).expect(204);
      const envelope = await waitForEvent(ownerSocket, 'comment:deleted');
      expect(envelope.actorId).toBe(fx.admins[0]!.id);
    });

    it('is not delivered to outsiders or to sockets that did not join the board', async () => {
      await t
        .post(`/cards/${cardId}/comments`, { body: 'private' }, { token: owner() })
        .expect(201);
      await waitForEvent(memberSocket, 'comment:created');
      await expectNoEvent(outsiderSocket, 150);
      await expectNoEvent(idleAdminSocket, 50);
    });

    it('400, 403, 404, 409 and a no-op edit emit no comment event', async () => {
      const id = randomUUID();
      const comment = (
        await t
          .post(`/cards/${cardId}/comments`, { id, body: 'mine' }, { token: owner() })
          .expect(201)
      ).body as CommentDto;
      await waitForEvent(memberSocket, 'comment:created');

      await t.post(`/cards/${cardId}/comments`, { body: '  ' }, { token: owner() }).expect(400);
      await t
        .post(`/cards/${cardId}/comments`, { id, body: 'dup' }, { token: owner() })
        .expect(409);
      await t
        .post(`/cards/${randomUUID()}/comments`, { body: 'x' }, { token: owner() })
        .expect(404);
      await t.patch(`/comments/${comment.id}`, { body: 'hijack' }, { token: member() }).expect(403);
      await t.delete(`/comments/${comment.id}`, { token: member() }).expect(403);
      await t.patch(`/comments/${comment.id}`, { body: 'mine' }, { token: owner() }).expect(200);
      await expectOnlySentinel();
    });
  });

  describe('card:updated after assignee / label changes', () => {
    it('assigning and unassigning broadcast the card with the new assigneeIds', async () => {
      const bob = fx.members[0]!;
      const add = randomUUID();
      await t.put(`/cards/${cardId}/assignees/${bob.id}`, undefined, asOwner(add)).expect(204);
      const added = await waitForEvent<{ card: { id: string; assigneeIds: string[] } }>(
        memberSocket,
        'card:updated',
      );
      expectEnvelope(added, add);
      expect(added.data.card).toMatchObject({ id: cardId, assigneeIds: [bob.id] });
      expect(added.data).not.toHaveProperty('description');

      const remove = randomUUID();
      await t.delete(`/cards/${cardId}/assignees/${bob.id}`, asOwner(remove)).expect(204);
      const removed = await waitForEvent<{ card: { assigneeIds: string[] } }>(
        memberSocket,
        'card:updated',
      );
      expectEnvelope(removed, remove);
      expect(removed.data.card.assigneeIds).toEqual([]);
    });

    it('attaching and detaching a label broadcast the card with the new labelIds', async () => {
      const label = await apiCreateLabel(t, owner(), boardId);
      await waitForEvent(memberSocket, 'label:created');
      const add = randomUUID();
      await t.put(`/cards/${cardId}/labels/${label.id}`, undefined, asOwner(add)).expect(204);
      const added = await waitForEvent<{ card: { labelIds: string[] } }>(
        memberSocket,
        'card:updated',
      );
      expectEnvelope(added, add);
      expect(added.data.card.labelIds).toEqual([label.id]);

      const remove = randomUUID();
      await t.delete(`/cards/${cardId}/labels/${label.id}`, asOwner(remove)).expect(204);
      const removed = await waitForEvent<{ card: { labelIds: string[] } }>(
        memberSocket,
        'card:updated',
      );
      expectEnvelope(removed, remove);
      expect(removed.data.card.labelIds).toEqual([]);
    });

    it('repeated PUT / DELETE and rejected links emit no extra event', async () => {
      const bob = fx.members[0]!;
      await t
        .put(`/cards/${cardId}/assignees/${bob.id}`, undefined, { token: owner() })
        .expect(204);
      await waitForEvent(memberSocket, 'card:updated');
      // The assignment notifies Bob asynchronously; consume it so it cannot land in the quiet window.
      await waitForEvent(memberSocket, 'notification:created');
      await t
        .put(`/cards/${cardId}/assignees/${bob.id}`, undefined, { token: owner() })
        .expect(204);
      await t
        .put(`/cards/${cardId}/assignees/${fx.outsider.id}`, undefined, { token: owner() })
        .expect(422);
      await t
        .put(`/cards/${cardId}/labels/${randomUUID()}`, undefined, { token: owner() })
        .expect(422);
      await t.delete(`/cards/${cardId}/labels/${randomUUID()}`, { token: owner() }).expect(204);
      await expectOnlySentinel();
    });

    it('PATCH of dueAt / completed broadcasts card:updated (badges of the other tab)', async () => {
      const due = '2030-05-06T07:08:09.000Z';
      await t
        .patch(`/cards/${cardId}`, { dueAt: due, completed: true }, { token: owner() })
        .expect(200);
      const envelope = await waitForEvent<{ card: { dueAt: string; completedAt: string | null } }>(
        memberSocket,
        'card:updated',
      );
      expect(envelope.data.card.dueAt).toBe(due);
      expect(envelope.data.card.completedAt).not.toBeNull();
    });
  });

  describe('attachment:created / attachment:deleted', () => {
    it('upload and delete reach the board room; the upload carries the DTO and mutation id', async () => {
      const created = randomUUID();
      const res = await request(t.server)
        .post(`/api/v1/cards/${cardId}/attachments`)
        .set('Authorization', `Bearer ${owner()}`)
        .set(MUTATION_HEADER, created)
        .attach('file', Buffer.from('png'), { filename: 'a.png', contentType: 'image/png' })
        .expect(201);
      const attachment = res.body as AttachmentDto;
      const createdEvent = await waitForEvent(memberSocket, 'attachment:created');
      expectEnvelope(createdEvent, created);
      expect(createdEvent.data).toEqual({ attachment });

      const deleted = randomUUID();
      await t.delete(`/attachments/${attachment.id}`, asOwner(deleted)).expect(204);
      const deletedEvent = await waitForEvent(memberSocket, 'attachment:deleted');
      expectEnvelope(deletedEvent, deleted);
      expect(deletedEvent.data).toEqual({ attachmentId: attachment.id, cardId });
      await expectNoEvent(outsiderSocket, 100);
      await expectNoEvent(idleAdminSocket, 50);
    });

    it('a failed upload (415, 502) and a forbidden delete emit nothing', async () => {
      const mine = await request(t.server)
        .post(`/api/v1/cards/${cardId}/attachments`)
        .set('Authorization', `Bearer ${owner()}`)
        .attach('file', Buffer.from('png'), { filename: 'a.png', contentType: 'image/png' })
        .expect(201);
      await waitForEvent(memberSocket, 'attachment:created');

      await request(t.server)
        .post(`/api/v1/cards/${cardId}/attachments`)
        .set('Authorization', `Bearer ${owner()}`)
        .attach('file', Buffer.from('x'), {
          filename: 'a.exe',
          contentType: 'application/x-msdownload',
        })
        .expect(415);
      cloud.failNextUpload();
      await request(t.server)
        .post(`/api/v1/cards/${cardId}/attachments`)
        .set('Authorization', `Bearer ${owner()}`)
        .attach('file', Buffer.from('x'), { filename: 'b.png', contentType: 'image/png' })
        .expect(502);
      await t
        .delete(`/attachments/${(mine.body as AttachmentDto).id}`, { token: member() })
        .expect(403);
      await expectOnlySentinel();
    });
  });

  describe('notification:created goes to the recipient user room only', () => {
    it('an assignment reaches every tab of the assignee, nobody else, with boardId null', async () => {
      const bob = fx.members[0]!;
      const bobTab2 = await connectSocket(url, bob.token);
      // bob's first socket (memberSocket) also joined the board; a user with no board open must
      // get the notification as well.
      const carol = fx.members[1]!;
      const carolSocket = await connectSocket(url, carol.token);

      const mutationId = randomUUID();
      await t
        .put(`/cards/${cardId}/assignees/${bob.id}`, undefined, asOwner(mutationId))
        .expect(204);

      for (const socket of [memberSocket, bobTab2]) {
        const envelope = await waitForEvent<{ notification: NotificationDto }>(
          socket,
          'notification:created',
        );
        expect(envelope.boardId).toBeNull();
        expect(envelope.actorId).toBe(fx.owner.id);
        expect(envelope.clientMutationId).toBe(mutationId);
        expect(envelope.data.notification).toMatchObject({
          type: 'CARD_ASSIGNED',
          cardId,
          boardId,
          readAt: null,
        });
      }
      // Sentinel on a board event, then nobody else saw a notification.
      await waitForEvent(ownerSocket, 'card:updated');
      expect(pendingEvents(ownerSocket)).not.toContain('notification:created');
      expect(pendingEvents(carolSocket)).toEqual([]);
      await expectNoEvent(outsiderSocket, 100);
      await expectNoEvent(idleAdminSocket, 50);
    });

    it('a comment notifies the card creator on their own sockets, not the board room', async () => {
      // Owner created the card; a member comments.
      await t.post(`/cards/${cardId}/comments`, { body: 'Ping' }, { token: member() }).expect(201);
      const envelope = await waitForEvent<{ notification: NotificationDto }>(
        ownerSocket,
        'notification:created',
      );
      expect(envelope.data.notification).toMatchObject({ type: 'COMMENT_ADDED', cardId });
      expect(envelope.actorId).toBe(fx.members[0]!.id);
      // The author does not notify themselves.
      await waitForEvent(memberSocket, 'comment:created');
      expect(pendingEvents(memberSocket)).not.toContain('notification:created');
    });
  });
});
