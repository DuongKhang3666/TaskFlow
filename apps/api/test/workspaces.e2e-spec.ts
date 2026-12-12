import { ErrorCode, memberDtoSchema, type MemberDto, workspaceDtoSchema } from '@taskflow/shared';
import { randomUUID } from 'node:crypto';
import {
  addMember,
  createActor,
  createBoardWithLists,
  createTestApp,
  createWorkspace,
  createWorkspaceWithMembers,
  expectError,
  resetDb,
  type TestApp,
  uniqueEmail,
} from './helpers';

describe('workspaces (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());
  beforeEach(() => resetDb(t.prisma));

  describe('POST /workspaces (US-WS-01)', () => {
    it('creates the workspace and makes the caller its only OWNER', async () => {
      const owner = await createActor(t);
      const res = await t
        .post(
          '/workspaces',
          { name: '  Acme  ', description: ' Our team ' },
          { token: owner.token },
        )
        .expect(201);

      const dto = workspaceDtoSchema.parse(res.body);
      expect(dto).toMatchObject({
        name: 'Acme',
        description: 'Our team',
        myRole: 'OWNER',
        memberCount: 1,
      });
      const members = await t.prisma.workspaceMember.findMany({ where: { workspaceId: dto.id } });
      expect(members).toHaveLength(1);
      expect(members[0]).toMatchObject({ userId: owner.id, role: 'OWNER' });
    });

    it('stores a blank description as null and accepts a missing one', async () => {
      const owner = await createActor(t);
      const blank = await t
        .post('/workspaces', { name: 'A', description: '   ' }, { token: owner.token })
        .expect(201);
      const missing = await t
        .post('/workspaces', { name: 'B' }, { token: owner.token })
        .expect(201);
      expect(blank.body.description).toBeNull();
      expect(missing.body.description).toBeNull();
    });

    it.each([
      ['an empty name', { name: '   ' }, 'name'],
      ['a missing name', {}, 'name'],
      ['a name over 60 characters', { name: 'n'.repeat(61) }, 'name'],
      [
        'a description over 500 characters',
        { name: 'ok', description: 'd'.repeat(501) },
        'description',
      ],
    ])('answers 400 VALIDATION_ERROR for %s', async (_label, payload, path) => {
      const owner = await createActor(t);
      const res = await t.post('/workspaces', payload, { token: owner.token }).expect(400);
      const body = expectError(res, 400, ErrorCode.VALIDATION_ERROR);
      expect(body.error.details?.map((detail) => detail.path)).toContain(path);
      expect(await t.prisma.workspace.count()).toBe(0);
    });

    it('accepts the boundary lengths (60 / 500)', async () => {
      const owner = await createActor(t);
      await t
        .post(
          '/workspaces',
          { name: 'n'.repeat(60), description: 'd'.repeat(500) },
          { token: owner.token },
        )
        .expect(201);
    });

    it('answers 401 without a token', async () => {
      const res = await t.post('/workspaces', { name: 'Nope' }).expect(401);
      expectError(res, 401, ErrorCode.UNAUTHORIZED);
    });
  });

  describe('GET /workspaces (US-WS-02)', () => {
    it('lists only my workspaces, newest first, with my role and the member count', async () => {
      const me = await createActor(t, { name: 'Me' });
      const other = await createActor(t, { name: 'Other' });
      const oldest = await createWorkspace(t, me.token, { name: 'Oldest' });
      const middle = await createWorkspace(t, other.token, { name: 'Middle (I am ADMIN)' });
      const newest = await createWorkspace(t, me.token, { name: 'Newest' });
      await createWorkspace(t, other.token, { name: 'Not mine' });
      await addMember(t.prisma, middle.id, me.id, 'ADMIN');
      await addMember(t.prisma, newest.id, other.id, 'MEMBER');
      // Distinct, explicit creation times: ordering must not depend on insert speed.
      for (const [id, daysAgo] of [
        [oldest.id, 3],
        [middle.id, 2],
        [newest.id, 1],
      ] as const) {
        await t.prisma.workspace.update({
          where: { id },
          data: { createdAt: new Date(Date.now() - daysAgo * 86_400_000) },
        });
      }

      const res = await t.get('/workspaces', { token: me.token }).expect(200);
      const list = (res.body as unknown[]).map((item) => workspaceDtoSchema.parse(item));
      expect(list.map((item) => [item.name, item.myRole, item.memberCount])).toEqual([
        ['Newest', 'OWNER', 2],
        ['Middle (I am ADMIN)', 'ADMIN', 2],
        ['Oldest', 'OWNER', 1],
      ]);
    });

    it('answers an empty array when I belong to no workspace', async () => {
      const me = await createActor(t);
      const res = await t.get('/workspaces', { token: me.token }).expect(200);
      expect(res.body).toEqual([]);
    });

    it('answers 401 without a token', async () => {
      const res = await t.get('/workspaces').expect(401);
      expectError(res, 401, ErrorCode.UNAUTHORIZED);
    });
  });

  describe('GET /workspaces/:workspaceId', () => {
    it('returns the workspace with the caller role for every role', async () => {
      const { workspace, owner, admins, members } = await createWorkspaceWithMembers(t);
      const cases = [
        [owner, 'OWNER'],
        [admins[0], 'ADMIN'],
        [members[0], 'MEMBER'],
      ] as const;
      for (const [actor, role] of cases) {
        const res = await t.get(`/workspaces/${workspace.id}`, { token: actor?.token }).expect(200);
        expect(workspaceDtoSchema.parse(res.body)).toMatchObject({
          id: workspace.id,
          myRole: role,
          memberCount: 3,
        });
      }
    });

    it('answers 404 NOT_FOUND to a non-member, identical to an unknown id', async () => {
      const { workspace, outsider } = await createWorkspaceWithMembers(t);
      const real = await t
        .get(`/workspaces/${workspace.id}`, { token: outsider.token })
        .expect(404);
      const unknown = await t
        .get(`/workspaces/${randomUUID()}`, { token: outsider.token })
        .expect(404);
      const a = expectError(real, 404, ErrorCode.NOT_FOUND);
      const b = expectError(unknown, 404, ErrorCode.NOT_FOUND);
      expect(a.error.message).toBe(b.error.message);
      expect(a.error.details).toEqual(b.error.details);
    });

    it('answers 400 VALIDATION_ERROR for an id that is not a UUID', async () => {
      const me = await createActor(t);
      const res = await t.get('/workspaces/not-a-uuid', { token: me.token }).expect(400);
      expectError(res, 400, ErrorCode.VALIDATION_ERROR);
    });
  });

  describe('PATCH /workspaces/:workspaceId (US-WS-03 AC1-AC2)', () => {
    it.each([['owner'], ['admin']] as const)('lets the %s rename and re-describe', async (who) => {
      const fixture = await createWorkspaceWithMembers(t);
      const actor = who === 'owner' ? fixture.owner : fixture.admins[0];
      const res = await t
        .patch(
          `/workspaces/${fixture.workspace.id}`,
          { name: 'Renamed', description: 'New text' },
          { token: actor?.token },
        )
        .expect(200);
      expect(workspaceDtoSchema.parse(res.body)).toMatchObject({
        name: 'Renamed',
        description: 'New text',
        myRole: who === 'owner' ? 'OWNER' : 'ADMIN',
      });
    });

    it('clears the description with null or an empty string and leaves omitted fields alone', async () => {
      const { workspace, owner } = await createWorkspaceWithMembers(t);
      await t
        .patch(`/workspaces/${workspace.id}`, { description: 'text' }, { token: owner.token })
        .expect(200);
      const cleared = await t
        .patch(`/workspaces/${workspace.id}`, { description: '' }, { token: owner.token })
        .expect(200);
      expect(cleared.body).toMatchObject({ name: workspace.name, description: null });
      const noop = await t
        .patch(`/workspaces/${workspace.id}`, {}, { token: owner.token })
        .expect(200);
      expect(noop.body).toMatchObject({ name: workspace.name, description: null });
    });

    it('answers 403 FORBIDDEN to a MEMBER and changes nothing', async () => {
      const { workspace, members } = await createWorkspaceWithMembers(t);
      const res = await t
        .patch(`/workspaces/${workspace.id}`, { name: 'Hacked' }, { token: members[0]?.token })
        .expect(403);
      expectError(res, 403, ErrorCode.FORBIDDEN);
      const stored = await t.prisma.workspace.findUniqueOrThrow({ where: { id: workspace.id } });
      expect(stored.name).toBe(workspace.name);
    });

    it('answers 400 VALIDATION_ERROR for an empty name', async () => {
      const { workspace, owner } = await createWorkspaceWithMembers(t);
      const res = await t
        .patch(`/workspaces/${workspace.id}`, { name: ' ' }, { token: owner.token })
        .expect(400);
      expectError(res, 400, ErrorCode.VALIDATION_ERROR);
    });

    it('answers 404 to a non-member', async () => {
      const { workspace, outsider } = await createWorkspaceWithMembers(t);
      const res = await t
        .patch(`/workspaces/${workspace.id}`, { name: 'x' }, { token: outsider.token })
        .expect(404);
      expectError(res, 404, ErrorCode.NOT_FOUND);
    });
  });

  describe('DELETE /workspaces/:workspaceId (US-WS-03 AC3)', () => {
    it.each([['admin'], ['member']] as const)('answers 403 FORBIDDEN to the %s', async (who) => {
      const fixture = await createWorkspaceWithMembers(t);
      const actor = who === 'admin' ? fixture.admins[0] : fixture.members[0];
      const res = await t
        .delete(`/workspaces/${fixture.workspace.id}`, { token: actor?.token })
        .expect(403);
      expectError(res, 403, ErrorCode.FORBIDDEN);
      expect(await t.prisma.workspace.count()).toBe(1);
    });

    it('answers 404 to a non-member', async () => {
      const { workspace, outsider } = await createWorkspaceWithMembers(t);
      const res = await t
        .delete(`/workspaces/${workspace.id}`, { token: outsider.token })
        .expect(404);
      expectError(res, 404, ErrorCode.NOT_FOUND);
      expect(await t.prisma.workspace.count()).toBe(1);
    });

    it('deletes the workspace and cascades to everything inside it, keeping users and other workspaces', async () => {
      const { workspace, owner, admins, members } = await createWorkspaceWithMembers(t);
      const other = await createWorkspace(t, owner.token, { name: 'Survivor' });
      const survivorBoard = await createBoardWithLists(t.prisma, other.id, owner.id);

      // A full tree inside the workspace to delete (boards have no REST API in this base).
      const tree = await createBoardWithLists(t.prisma, workspace.id, owner.id, { lists: 2 });
      const cardId = tree.cardIds[0] ?? '';
      const label = await t.prisma.label.create({
        data: { boardId: tree.boardId, name: 'Bug', color: 'RED' },
      });
      await t.prisma.cardLabel.create({ data: { cardId, labelId: label.id } });
      await t.prisma.cardAssignee.create({
        data: { cardId, userId: members[0]?.id ?? '', assignedById: owner.id },
      });
      await t.prisma.comment.create({
        data: { cardId, authorId: admins[0]?.id ?? '', body: 'hello' },
      });
      await t.prisma.attachment.create({
        data: {
          cardId,
          uploadedById: owner.id,
          publicId: 'taskflow-test/file-1',
          resourceType: 'raw',
          url: 'https://example.test/file-1.pdf',
          fileName: 'file-1.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 123,
        },
      });
      await t.prisma.notification.create({
        data: {
          userId: members[0]?.id ?? '',
          type: 'CARD_ASSIGNED',
          workspaceId: workspace.id,
          boardId: tree.boardId,
          cardId,
          data: {},
        },
      });
      await t
        .post(
          `/workspaces/${workspace.id}/invitations`,
          { email: uniqueEmail('pending'), role: 'MEMBER' },
          { token: owner.token },
        )
        .expect(201);

      await t.delete(`/workspaces/${workspace.id}`, { token: owner.token }).expect(204);

      const where = { workspaceId: workspace.id };
      expect(await t.prisma.workspace.count({ where: { id: workspace.id } })).toBe(0);
      expect(await t.prisma.workspaceMember.count({ where })).toBe(0);
      expect(await t.prisma.workspaceInvitation.count({ where })).toBe(0);
      expect(await t.prisma.board.count({ where })).toBe(0);
      expect(await t.prisma.list.count({ where: { boardId: tree.boardId } })).toBe(0);
      expect(await t.prisma.card.count({ where: { boardId: tree.boardId } })).toBe(0);
      expect(await t.prisma.label.count({ where: { boardId: tree.boardId } })).toBe(0);
      expect(await t.prisma.cardLabel.count()).toBe(0);
      expect(await t.prisma.cardAssignee.count()).toBe(0);
      expect(await t.prisma.comment.count()).toBe(0);
      expect(await t.prisma.attachment.count()).toBe(0);
      expect(await t.prisma.notification.count({ where })).toBe(0);

      // Users and unrelated workspaces are untouched.
      expect(await t.prisma.user.count()).toBe(4);
      expect(await t.prisma.board.count({ where: { id: survivorBoard.boardId } })).toBe(1);
      expect(await t.prisma.card.count({ where: { boardId: survivorBoard.boardId } })).toBe(2);

      // The workspace is gone for everybody, even its former owner.
      const res = await t.get(`/workspaces/${workspace.id}`, { token: owner.token }).expect(404);
      expectError(res, 404, ErrorCode.NOT_FOUND);
    });
  });

  describe('POST /workspaces/:workspaceId/transfer-ownership (US-WS-07)', () => {
    async function ownersOf(workspaceId: string): Promise<string[]> {
      const rows = await t.prisma.workspaceMember.findMany({
        where: { workspaceId, role: 'OWNER' },
      });
      return rows.map((row) => row.userId);
    }

    it.each([['ADMIN'], ['MEMBER']] as const)(
      'moves the ownership to a %s: new OWNER, old owner becomes ADMIN, exactly one OWNER remains',
      async (targetRole) => {
        const fixture = await createWorkspaceWithMembers(t);
        const target = targetRole === 'ADMIN' ? fixture.admins[0] : fixture.members[0];
        const res = await t
          .post(
            `/workspaces/${fixture.workspace.id}/transfer-ownership`,
            { userId: target?.id },
            { token: fixture.owner.token },
          )
          .expect(200);

        const list = (res.body as unknown[]).map((item) => memberDtoSchema.parse(item));
        const roles = Object.fromEntries(list.map((member) => [member.user.id, member.role]));
        expect(roles[target?.id ?? '']).toBe('OWNER');
        expect(roles[fixture.owner.id]).toBe('ADMIN');
        expect(list.filter((member) => member.role === 'OWNER')).toHaveLength(1);
        expect(list[0]?.role).toBe('OWNER');
        expect(await ownersOf(fixture.workspace.id)).toEqual([target?.id]);
      },
    );

    it('gives the new owner the owner powers and takes them from the old one', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const heir = fixture.admins[0];
      await t
        .post(
          `/workspaces/${fixture.workspace.id}/transfer-ownership`,
          { userId: heir?.id },
          { token: fixture.owner.token },
        )
        .expect(200);

      const oldOwnerDelete = await t
        .delete(`/workspaces/${fixture.workspace.id}`, { token: fixture.owner.token })
        .expect(403);
      expectError(oldOwnerDelete, 403, ErrorCode.FORBIDDEN);
      // The old owner (now ADMIN) can leave; the new owner cannot.
      const leave = await t
        .delete(`/workspaces/${fixture.workspace.id}/members/${heir?.id}`, { token: heir?.token })
        .expect(409);
      expectError(leave, 409, ErrorCode.OWNER_CANNOT_LEAVE);
      await t.delete(`/workspaces/${fixture.workspace.id}`, { token: heir?.token }).expect(204);
    });

    it('answers 422 TARGET_NOT_MEMBER when the target is not in the workspace', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const res = await t
        .post(
          `/workspaces/${fixture.workspace.id}/transfer-ownership`,
          { userId: fixture.outsider.id },
          { token: fixture.owner.token },
        )
        .expect(422);
      expectError(res, 422, ErrorCode.TARGET_NOT_MEMBER);
      expect(await ownersOf(fixture.workspace.id)).toEqual([fixture.owner.id]);
    });

    it('answers 400 VALIDATION_ERROR when transferring to yourself or sending a bad userId', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const url = `/workspaces/${fixture.workspace.id}/transfer-ownership`;
      const self = await t.post(url, { userId: fixture.owner.id }, { token: fixture.owner.token });
      expectError(self, 400, ErrorCode.VALIDATION_ERROR);
      const bad = await t.post(url, { userId: 'nope' }, { token: fixture.owner.token });
      expectError(bad, 400, ErrorCode.VALIDATION_ERROR);
      expect(await ownersOf(fixture.workspace.id)).toEqual([fixture.owner.id]);
    });

    it.each([['admin'], ['member']] as const)('answers 403 FORBIDDEN to the %s', async (who) => {
      const fixture = await createWorkspaceWithMembers(t);
      const actor = who === 'admin' ? fixture.admins[0] : fixture.members[0];
      const res = await t
        .post(
          `/workspaces/${fixture.workspace.id}/transfer-ownership`,
          { userId: actor?.id },
          { token: actor?.token },
        )
        .expect(403);
      expectError(res, 403, ErrorCode.FORBIDDEN);
      expect(await ownersOf(fixture.workspace.id)).toEqual([fixture.owner.id]);
    });

    it('answers 404 to a non-member', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const res = await t
        .post(
          `/workspaces/${fixture.workspace.id}/transfer-ownership`,
          { userId: fixture.members[0]?.id },
          { token: fixture.outsider.token },
        )
        .expect(404);
      expectError(res, 404, ErrorCode.NOT_FOUND);
    });

    it('keeps exactly one OWNER when the owner fires two transfers at once', async () => {
      const fixture = await createWorkspaceWithMembers(t, { admins: 2 });
      const [a, b] = fixture.admins;
      const url = `/workspaces/${fixture.workspace.id}/transfer-ownership`;
      const results = await Promise.all([
        t.post(url, { userId: a?.id }, { token: fixture.owner.token }),
        t.post(url, { userId: b?.id }, { token: fixture.owner.token }),
      ]);
      expect(results.filter((res) => res.status === 200).length).toBeGreaterThanOrEqual(1);
      const owners = await ownersOf(fixture.workspace.id);
      expect(owners).toHaveLength(1);
      const members = (await t
        .get(`/workspaces/${fixture.workspace.id}/members`, { token: fixture.owner.token })
        .then((res) => res.body)) as MemberDto[];
      expect(members.filter((member) => member.role === 'OWNER')).toHaveLength(1);
    });
  });

  describe('database invariants behind the API (spec 7.4)', () => {
    it('the partial unique index workspace_members_one_owner rejects a second OWNER with P2002', async () => {
      const { workspace, members } = await createWorkspaceWithMembers(t);
      await expect(
        t.prisma.workspaceMember.update({
          where: {
            workspaceId_userId: { workspaceId: workspace.id, userId: members[0]?.id ?? '' },
          },
          data: { role: 'OWNER' },
        }),
      ).rejects.toMatchObject({ code: 'P2002' });
    });

    it('the unique key (workspace, user) rejects a duplicate membership with P2002', async () => {
      const { workspace, members } = await createWorkspaceWithMembers(t);
      await expect(
        t.prisma.workspaceMember.create({
          data: { workspaceId: workspace.id, userId: members[0]?.id ?? '', role: 'ADMIN' },
        }),
      ).rejects.toMatchObject({ code: 'P2002' });
    });
  });
});
