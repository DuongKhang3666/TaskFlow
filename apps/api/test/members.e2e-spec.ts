import { randomUUID } from 'node:crypto';
import { ErrorCode, type MemberDto, memberDtoSchema } from '@taskflow/shared';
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
} from './helpers';

describe('members (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());
  beforeEach(() => resetDb(t.prisma));

  const membersUrl = (workspaceId: string, userId?: string) =>
    `/workspaces/${workspaceId}/members${userId ? `/${userId}` : ''}`;

  async function roleOf(workspaceId: string, userId: string): Promise<string | undefined> {
    const row = await t.prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
    });
    return row?.role;
  }

  describe('GET /workspaces/:workspaceId/members', () => {
    it('lists OWNER, then ADMINs, then MEMBERs, each group by name', async () => {
      const owner = await createActor(t, { name: 'Zed Owner', email: 'owner@example.test' });
      const workspace = await createWorkspace(t, owner.token);
      for (const [name, role] of [
        ['Carol', 'MEMBER'],
        ['Alice', 'MEMBER'],
        ['Zoe', 'ADMIN'],
        ['Bob', 'ADMIN'],
      ] as const) {
        const user = await createActor(t, { name });
        await addMember(t.prisma, workspace.id, user.id, role);
      }

      const res = await t.get(membersUrl(workspace.id), { token: owner.token }).expect(200);
      const list = (res.body as unknown[]).map((item) => memberDtoSchema.parse(item));
      expect(list.map((member) => [member.user.name, member.role])).toEqual([
        ['Zed Owner', 'OWNER'],
        ['Bob', 'ADMIN'],
        ['Zoe', 'ADMIN'],
        ['Alice', 'MEMBER'],
        ['Carol', 'MEMBER'],
      ]);
      expect(list[0]?.user.email).toBe('owner@example.test');
    });

    it('is readable by every role and answers 404 to a non-member', async () => {
      const { workspace, owner, admins, members, outsider } = await createWorkspaceWithMembers(t);
      for (const actor of [owner, admins[0], members[0]]) {
        await t.get(membersUrl(workspace.id), { token: actor?.token }).expect(200);
      }
      const res = await t.get(membersUrl(workspace.id), { token: outsider.token }).expect(404);
      expectError(res, 404, ErrorCode.NOT_FOUND);
    });
  });

  describe('PATCH /workspaces/:workspaceId/members/:userId (US-WS-06 AC1, AC3)', () => {
    it('lets the OWNER promote a MEMBER to ADMIN and demote an ADMIN to MEMBER', async () => {
      const { workspace, owner, admins, members } = await createWorkspaceWithMembers(t);
      const promoted = await t
        .patch(membersUrl(workspace.id, members[0]?.id), { role: 'ADMIN' }, { token: owner.token })
        .expect(200);
      expect(memberDtoSchema.parse(promoted.body)).toMatchObject({
        role: 'ADMIN',
        user: { id: members[0]?.id },
      });
      const demoted = await t
        .patch(membersUrl(workspace.id, admins[0]?.id), { role: 'MEMBER' }, { token: owner.token })
        .expect(200);
      expect(demoted.body.role).toBe('MEMBER');
      expect(await roleOf(workspace.id, members[0]?.id ?? '')).toBe('ADMIN');
      expect(await roleOf(workspace.id, admins[0]?.id ?? '')).toBe('MEMBER');
    });

    it('is idempotent when the role does not change', async () => {
      const { workspace, owner, members } = await createWorkspaceWithMembers(t);
      const res = await t
        .patch(membersUrl(workspace.id, members[0]?.id), { role: 'MEMBER' }, { token: owner.token })
        .expect(200);
      expect(res.body.role).toBe('MEMBER');
    });

    it.each([['admin'], ['member']] as const)('answers 403 FORBIDDEN to the %s', async (who) => {
      const { workspace, admins, members } = await createWorkspaceWithMembers(t, { members: 2 });
      const actor = who === 'admin' ? admins[0] : members[0];
      const res = await t
        .patch(membersUrl(workspace.id, members[1]?.id), { role: 'ADMIN' }, { token: actor?.token })
        .expect(403);
      expectError(res, 403, ErrorCode.FORBIDDEN);
      expect(await roleOf(workspace.id, members[1]?.id ?? '')).toBe('MEMBER');
    });

    it.each([['owner'], ['admin'], ['member']] as const)(
      'answers 403 CANNOT_MODIFY_OWNER when the %s targets the OWNER',
      async (who) => {
        const fixture = await createWorkspaceWithMembers(t);
        const actor =
          who === 'owner'
            ? fixture.owner
            : who === 'admin'
              ? fixture.admins[0]
              : fixture.members[0];
        const res = await t
          .patch(
            membersUrl(fixture.workspace.id, fixture.owner.id),
            { role: 'MEMBER' },
            { token: actor?.token },
          )
          .expect(403);
        expectError(res, 403, ErrorCode.CANNOT_MODIFY_OWNER);
        expect(await roleOf(fixture.workspace.id, fixture.owner.id)).toBe('OWNER');
      },
    );

    it('rejects OWNER as a requested role with 400 (ownership moves only through transfer)', async () => {
      const { workspace, owner, members } = await createWorkspaceWithMembers(t);
      const res = await t
        .patch(membersUrl(workspace.id, members[0]?.id), { role: 'OWNER' }, { token: owner.token })
        .expect(400);
      expectError(res, 400, ErrorCode.VALIDATION_ERROR);
      expect(await roleOf(workspace.id, members[0]?.id ?? '')).toBe('MEMBER');
    });

    it('answers 404 when the target is not a member (even if the user exists) or does not exist', async () => {
      const { workspace, owner, outsider } = await createWorkspaceWithMembers(t);
      for (const userId of [outsider.id, randomUUID()]) {
        const res = await t
          .patch(membersUrl(workspace.id, userId), { role: 'ADMIN' }, { token: owner.token })
          .expect(404);
        expectError(res, 404, ErrorCode.NOT_FOUND);
      }
    });

    it('answers 404 to a non-member caller', async () => {
      const { workspace, members, outsider } = await createWorkspaceWithMembers(t);
      const res = await t
        .patch(
          membersUrl(workspace.id, members[0]?.id),
          { role: 'ADMIN' },
          { token: outsider.token },
        )
        .expect(404);
      expectError(res, 404, ErrorCode.NOT_FOUND);
    });
  });

  describe('DELETE /workspaces/:workspaceId/members/:userId (US-WS-06 AC2-AC5)', () => {
    it('lets the OWNER remove an ADMIN and a MEMBER', async () => {
      const { workspace, owner, admins, members } = await createWorkspaceWithMembers(t);
      await t.delete(membersUrl(workspace.id, admins[0]?.id), { token: owner.token }).expect(204);
      await t.delete(membersUrl(workspace.id, members[0]?.id), { token: owner.token }).expect(204);
      expect(await t.prisma.workspaceMember.count({ where: { workspaceId: workspace.id } })).toBe(
        1,
      );
    });

    it('lets an ADMIN remove a MEMBER but not another ADMIN', async () => {
      const { workspace, admins, members } = await createWorkspaceWithMembers(t, { admins: 2 });
      const forbidden = await t
        .delete(membersUrl(workspace.id, admins[1]?.id), { token: admins[0]?.token })
        .expect(403);
      expectError(forbidden, 403, ErrorCode.FORBIDDEN);
      expect(await roleOf(workspace.id, admins[1]?.id ?? '')).toBe('ADMIN');

      await t
        .delete(membersUrl(workspace.id, members[0]?.id), { token: admins[0]?.token })
        .expect(204);
      expect(await roleOf(workspace.id, members[0]?.id ?? '')).toBeUndefined();
    });

    it('answers 403 FORBIDDEN when a MEMBER removes somebody else', async () => {
      const { workspace, members } = await createWorkspaceWithMembers(t, { members: 2 });
      const res = await t
        .delete(membersUrl(workspace.id, members[1]?.id), { token: members[0]?.token })
        .expect(403);
      expectError(res, 403, ErrorCode.FORBIDDEN);
    });

    it.each([['owner'], ['admin'], ['member']] as const)(
      'answers CANNOT_MODIFY_OWNER when the %s removes the OWNER',
      async (who) => {
        const fixture = await createWorkspaceWithMembers(t);
        const actor =
          who === 'owner'
            ? fixture.owner
            : who === 'admin'
              ? fixture.admins[0]
              : fixture.members[0];
        // The OWNER removing themselves is the "leave" case, answered with OWNER_CANNOT_LEAVE.
        const expected =
          who === 'owner'
            ? { status: 409, code: ErrorCode.OWNER_CANNOT_LEAVE }
            : { status: 403, code: ErrorCode.CANNOT_MODIFY_OWNER };
        const res = await t.delete(membersUrl(fixture.workspace.id, fixture.owner.id), {
          token: actor?.token,
        });
        expectError(res, expected.status, expected.code);
        expect(await roleOf(fixture.workspace.id, fixture.owner.id)).toBe('OWNER');
      },
    );

    it.each([['admin'], ['member']] as const)('lets the %s leave the workspace', async (who) => {
      const { workspace, admins, members, owner } = await createWorkspaceWithMembers(t);
      const actor = who === 'admin' ? admins[0] : members[0];
      await t.delete(membersUrl(workspace.id, actor?.id), { token: actor?.token }).expect(204);
      expect(await roleOf(workspace.id, actor?.id ?? '')).toBeUndefined();

      // Having left, the user is an outsider: 404, and the workspace disappears from their list.
      const res = await t.get(`/workspaces/${workspace.id}`, { token: actor?.token }).expect(404);
      expectError(res, 404, ErrorCode.NOT_FOUND);
      const list = await t.get('/workspaces', { token: actor?.token }).expect(200);
      expect(list.body).toEqual([]);
      await t.get(`/workspaces/${workspace.id}`, { token: owner.token }).expect(200);
    });

    it('answers 409 OWNER_CANNOT_LEAVE to the OWNER leaving', async () => {
      const { workspace, owner } = await createWorkspaceWithMembers(t);
      const res = await t
        .delete(membersUrl(workspace.id, owner.id), { token: owner.token })
        .expect(409);
      expectError(res, 409, ErrorCode.OWNER_CANNOT_LEAVE);
    });

    it('answers 404 for a target that is not a member and for a non-member caller', async () => {
      const { workspace, owner, outsider, members } = await createWorkspaceWithMembers(t);
      const missing = await t
        .delete(membersUrl(workspace.id, outsider.id), { token: owner.token })
        .expect(404);
      expectError(missing, 404, ErrorCode.NOT_FOUND);
      const outsiderCall = await t
        .delete(membersUrl(workspace.id, members[0]?.id), { token: outsider.token })
        .expect(404);
      expectError(outsiderCall, 404, ErrorCode.NOT_FOUND);
      expect(await roleOf(workspace.id, members[0]?.id ?? '')).toBe('MEMBER');
    });

    it('removes the card assignments of the removed member in this workspace only', async () => {
      const { workspace, owner, members } = await createWorkspaceWithMembers(t, { members: 2 });
      const [leaving, staying] = members;
      const here = await createBoardWithLists(t.prisma, workspace.id, owner.id, { lists: 2 });
      const [cardA = '', cardB = ''] = here.cardIds;

      // The same user also works in another workspace: those assignments must survive.
      const otherOwner = await createActor(t);
      const other = await createWorkspace(t, otherOwner.token, { name: 'Other' });
      await addMember(t.prisma, other.id, leaving?.id ?? '', 'MEMBER');
      const elsewhere = await createBoardWithLists(t.prisma, other.id, otherOwner.id, { lists: 1 });
      const otherCard = elsewhere.cardIds[0] ?? '';

      await t.prisma.cardAssignee.createMany({
        data: [
          { cardId: cardA, userId: leaving?.id ?? '' },
          { cardId: cardB, userId: leaving?.id ?? '' },
          { cardId: cardA, userId: staying?.id ?? '' },
          { cardId: otherCard, userId: leaving?.id ?? '' },
        ],
      });

      await t.delete(membersUrl(workspace.id, leaving?.id), { token: owner.token }).expect(204);

      const remaining = await t.prisma.cardAssignee.findMany({
        select: { cardId: true, userId: true },
        orderBy: [{ cardId: 'asc' }, { userId: 'asc' }],
      });
      const expected = [
        { cardId: cardA, userId: staying?.id ?? '' },
        { cardId: otherCard, userId: leaving?.id ?? '' },
      ].sort((a, b) => (a.cardId + a.userId).localeCompare(b.cardId + b.userId));
      expect(remaining).toEqual(expected);
      // The cards themselves stay.
      expect(await t.prisma.card.count({ where: { boardId: here.boardId } })).toBe(2);
    });

    it('also removes the assignments when a member leaves on their own', async () => {
      const { workspace, owner, members } = await createWorkspaceWithMembers(t);
      const board = await createBoardWithLists(t.prisma, workspace.id, owner.id, { lists: 1 });
      await t.prisma.cardAssignee.create({
        data: { cardId: board.cardIds[0] ?? '', userId: members[0]?.id ?? '' },
      });
      await t
        .delete(membersUrl(workspace.id, members[0]?.id), { token: members[0]?.token })
        .expect(204);
      expect(await t.prisma.cardAssignee.count()).toBe(0);
    });

    it('lets a removed member be invited again and listed once', async () => {
      const { workspace, owner, members } = await createWorkspaceWithMembers(t);
      await t.delete(membersUrl(workspace.id, members[0]?.id), { token: owner.token }).expect(204);
      await addMember(t.prisma, workspace.id, members[0]?.id ?? '', 'MEMBER');
      const res = await t.get(membersUrl(workspace.id), { token: owner.token }).expect(200);
      const ids = (res.body as MemberDto[]).map((member) => member.user.id);
      expect(ids.filter((id) => id === members[0]?.id)).toHaveLength(1);
    });
  });
});
