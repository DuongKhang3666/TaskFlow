import { randomUUID } from 'node:crypto';
import {
  type CreateInvitationResponse,
  createInvitationResponseSchema,
  ErrorCode,
  INVITATION_TTL_DAYS,
  invitationDtoSchema,
  invitationPreviewDtoSchema,
  myInvitationDtoSchema,
  workspaceDtoSchema,
} from '@taskflow/shared';
import { hashInvitationToken } from '../src/workspaces/invitation-token';
import {
  type Actor,
  addMember,
  createActor,
  createTestApp,
  createWorkspaceWithMembers,
  expectError,
  resetDb,
  type TestApp,
  type WorkspaceFixture,
  uniqueEmail,
} from './helpers';
import { TEST_ORIGIN } from './constants';

const DAY_MS = 86_400_000;

describe('invitations (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());
  beforeEach(() => resetDb(t.prisma));

  const invitationsUrl = (workspaceId: string, invitationId?: string) =>
    `/workspaces/${workspaceId}/invitations${invitationId ? `/${invitationId}` : ''}`;

  /** `POST /workspaces/:id/invitations` as `by`, expecting 201. */
  async function invite(
    fixture: WorkspaceFixture,
    email: string,
    role: 'ADMIN' | 'MEMBER' = 'MEMBER',
    by: Actor = fixture.owner,
  ): Promise<CreateInvitationResponse> {
    const res = await t
      .post(invitationsUrl(fixture.workspace.id), { email, role }, { token: by.token })
      .expect(201);
    return createInvitationResponseSchema.parse(res.body);
  }

  const tokenOf = (inviteUrl: string) => inviteUrl.split('/invite/')[1] ?? '';

  async function expire(invitationId: string): Promise<void> {
    await t.prisma.workspaceInvitation.update({
      where: { id: invitationId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
  }

  async function statusOf(invitationId: string): Promise<string | undefined> {
    const row = await t.prisma.workspaceInvitation.findUnique({ where: { id: invitationId } });
    return row?.status;
  }

  describe('POST /workspaces/:workspaceId/invitations (US-WS-04)', () => {
    it.each([['ADMIN'], ['MEMBER']] as const)(
      'lets the OWNER invite a %s: PENDING for 7 days and an /invite/<token> link',
      async (role) => {
        const fixture = await createWorkspaceWithMembers(t);
        const email = uniqueEmail('invitee');
        const before = Date.now();
        const result = await invite(fixture, email, role);

        expect(result.invitation).toMatchObject({
          workspaceId: fixture.workspace.id,
          email,
          role,
          status: 'PENDING',
          invitedBy: { id: fixture.owner.id, name: 'Owner' },
        });
        const expiresAt = new Date(result.invitation.expiresAt).getTime();
        expect(expiresAt).toBeGreaterThan(before + INVITATION_TTL_DAYS * DAY_MS - 60_000);
        expect(expiresAt).toBeLessThan(Date.now() + INVITATION_TTL_DAYS * DAY_MS + 60_000);

        expect(result.inviteUrl).toMatch(new RegExp(`^${TEST_ORIGIN}/invite/[A-Za-z0-9_-]{43}$`));
        // Only the sha256 of the token is stored; the raw token is never persisted.
        const row = await t.prisma.workspaceInvitation.findUniqueOrThrow({
          where: { id: result.invitation.id },
        });
        expect(row.tokenHash).toBe(hashInvitationToken(tokenOf(result.inviteUrl)));
        expect(row.tokenHash).not.toContain(tokenOf(result.inviteUrl));
        expect(JSON.stringify(result.invitation)).not.toContain(row.tokenHash);
      },
    );

    it('normalises the e-mail to lower case', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const result = await invite(fixture, '  Mixed.Case@Example.TEST ');
      expect(result.invitation.email).toBe('mixed.case@example.test');
    });

    it('lets an ADMIN invite a MEMBER but answers 403 FORBIDDEN for an ADMIN invite (AC2)', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const admin = fixture.admins[0] as Actor;
      await invite(fixture, uniqueEmail(), 'MEMBER', admin);

      const res = await t
        .post(
          invitationsUrl(fixture.workspace.id),
          { email: uniqueEmail(), role: 'ADMIN' },
          { token: admin.token },
        )
        .expect(403);
      expectError(res, 403, ErrorCode.FORBIDDEN);
      expect(await t.prisma.workspaceInvitation.count()).toBe(1);
    });

    it('answers 403 FORBIDDEN to a MEMBER', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const res = await t
        .post(
          invitationsUrl(fixture.workspace.id),
          { email: uniqueEmail(), role: 'MEMBER' },
          { token: fixture.members[0]?.token },
        )
        .expect(403);
      expectError(res, 403, ErrorCode.FORBIDDEN);
    });

    it('answers 404 to a non-member', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const res = await t
        .post(
          invitationsUrl(fixture.workspace.id),
          { email: uniqueEmail(), role: 'MEMBER' },
          { token: fixture.outsider.token },
        )
        .expect(404);
      expectError(res, 404, ErrorCode.NOT_FOUND);
    });

    it('answers 409 ALREADY_MEMBER when the e-mail belongs to a member, whatever the case (AC3)', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const member = fixture.members[0] as Actor;
      const res = await t
        .post(
          invitationsUrl(fixture.workspace.id),
          { email: member.email.toUpperCase(), role: 'MEMBER' },
          { token: fixture.owner.token },
        )
        .expect(409);
      expectError(res, 409, ErrorCode.ALREADY_MEMBER);
      expect(await t.prisma.workspaceInvitation.count()).toBe(0);
    });

    it('answers 409 INVITATION_PENDING_EXISTS for a second invite to the same e-mail (AC4)', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const email = uniqueEmail();
      await invite(fixture, email);
      const res = await t
        .post(
          invitationsUrl(fixture.workspace.id),
          { email: email.toUpperCase(), role: 'ADMIN' },
          { token: fixture.owner.token },
        )
        .expect(409);
      expectError(res, 409, ErrorCode.INVITATION_PENDING_EXISTS);
      expect(await t.prisma.workspaceInvitation.count()).toBe(1);
    });

    it('allows the same e-mail to be invited to two different workspaces', async () => {
      const a = await createWorkspaceWithMembers(t);
      const b = await createWorkspaceWithMembers(t);
      const email = uniqueEmail();
      await invite(a, email);
      await invite(b, email);
      expect(await t.prisma.workspaceInvitation.count({ where: { email } })).toBe(2);
    });

    it('maps the partial unique index to 409 when two invites race (one 201, one 409)', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const email = uniqueEmail();
      const send = () =>
        t.post(
          invitationsUrl(fixture.workspace.id),
          { email, role: 'MEMBER' },
          { token: fixture.owner.token },
        );
      const results = await Promise.all([send(), send(), send()]);
      expect(results.filter((res) => res.status === 201)).toHaveLength(1);
      for (const res of results.filter((item) => item.status !== 201)) {
        expectError(res, 409, ErrorCode.INVITATION_PENDING_EXISTS);
      }
      expect(await t.prisma.workspaceInvitation.count({ where: { status: 'PENDING' } })).toBe(1);
    });

    it('re-invites after the previous invitation was revoked, declined, or has expired', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const email = uniqueEmail();

      const first = await invite(fixture, email);
      await t
        .delete(invitationsUrl(fixture.workspace.id, first.invitation.id), {
          token: fixture.owner.token,
        })
        .expect(204);

      const second = await invite(fixture, email);
      await expire(second.invitation.id);

      // The expired PENDING row still holds the partial unique index until it is settled lazily.
      const third = await invite(fixture, email);
      expect(await statusOf(second.invitation.id)).toBe('EXPIRED');
      expect(await statusOf(third.invitation.id)).toBe('PENDING');
    });

    it.each([
      ['an invalid e-mail', { email: 'nope', role: 'MEMBER' }, 'email'],
      ['a missing role', { email: 'a@example.test' }, 'role'],
      ['the OWNER role', { email: 'a@example.test', role: 'OWNER' }, 'role'],
      ['an unknown role', { email: 'a@example.test', role: 'GUEST' }, 'role'],
    ])('answers 400 VALIDATION_ERROR for %s', async (_label, payload, path) => {
      const fixture = await createWorkspaceWithMembers(t);
      const res = await t
        .post(invitationsUrl(fixture.workspace.id), payload, { token: fixture.owner.token })
        .expect(400);
      const body = expectError(res, 400, ErrorCode.VALIDATION_ERROR);
      expect(body.error.details?.map((detail) => detail.path)).toContain(path);
    });
  });

  describe('GET /workspaces/:workspaceId/invitations', () => {
    it('lists only PENDING invitations, newest first, to OWNER and ADMIN', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const [one, two, three, four] = [
        await invite(fixture, uniqueEmail('one')),
        await invite(fixture, uniqueEmail('two')),
        await invite(fixture, uniqueEmail('three')),
        await invite(fixture, uniqueEmail('four')),
      ];
      await t
        .delete(invitationsUrl(fixture.workspace.id, two.invitation.id), {
          token: fixture.owner.token,
        })
        .expect(204);
      await expire(three.invitation.id);
      // Explicit creation times: the order must not depend on insert speed.
      await t.prisma.workspaceInvitation.update({
        where: { id: one.invitation.id },
        data: { createdAt: new Date(Date.now() - 2 * DAY_MS) },
      });
      await t.prisma.workspaceInvitation.update({
        where: { id: four.invitation.id },
        data: { createdAt: new Date(Date.now() - DAY_MS) },
      });

      for (const actor of [fixture.owner, fixture.admins[0] as Actor]) {
        const res = await t
          .get(invitationsUrl(fixture.workspace.id), { token: actor.token })
          .expect(200);
        const list = (res.body as unknown[]).map((item) => invitationDtoSchema.parse(item));
        expect(list.map((item) => item.id)).toEqual([four.invitation.id, one.invitation.id]);
        expect(list.every((item) => item.status === 'PENDING')).toBe(true);
      }
      // The expired one was settled on the way.
      expect(await statusOf(three.invitation.id)).toBe('EXPIRED');
    });

    it('answers 403 to a MEMBER and 404 to a non-member', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const member = await t
        .get(invitationsUrl(fixture.workspace.id), { token: fixture.members[0]?.token })
        .expect(403);
      expectError(member, 403, ErrorCode.FORBIDDEN);
      const outsider = await t
        .get(invitationsUrl(fixture.workspace.id), { token: fixture.outsider.token })
        .expect(404);
      expectError(outsider, 404, ErrorCode.NOT_FOUND);
    });
  });

  describe('DELETE /workspaces/:workspaceId/invitations/:invitationId', () => {
    it('revokes a pending invitation (204) and the link stops working', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const invitee = await createActor(t);
      const { invitation } = await invite(fixture, invitee.email);

      await t
        .delete(invitationsUrl(fixture.workspace.id, invitation.id), {
          token: fixture.admins[0]?.token,
        })
        .expect(204);
      expect(await statusOf(invitation.id)).toBe('REVOKED');
      expect(
        await t.prisma.workspaceInvitation.findUniqueOrThrow({ where: { id: invitation.id } }),
      ).toMatchObject({ respondedAt: expect.any(Date) });

      const accept = await t
        .post(`/invitations/${invitation.id}/accept`, undefined, { token: invitee.token })
        .expect(409);
      expectError(accept, 409, ErrorCode.INVITATION_INVALID_STATE);
      const mine = await t.get('/invitations', { token: invitee.token }).expect(200);
      expect(mine.body).toEqual([]);
    });

    it('answers 409 INVITATION_INVALID_STATE for an invitation that is no longer pending', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const { invitation } = await invite(fixture, uniqueEmail());
      const url = invitationsUrl(fixture.workspace.id, invitation.id);
      await t.delete(url, { token: fixture.owner.token }).expect(204);
      const again = await t.delete(url, { token: fixture.owner.token }).expect(409);
      expectError(again, 409, ErrorCode.INVITATION_INVALID_STATE);

      const expired = await invite(fixture, uniqueEmail());
      await expire(expired.invitation.id);
      const res = await t
        .delete(invitationsUrl(fixture.workspace.id, expired.invitation.id), {
          token: fixture.owner.token,
        })
        .expect(409);
      expectError(res, 409, ErrorCode.INVITATION_INVALID_STATE);
    });

    it('answers 404 for an unknown id and for an invitation of another workspace', async () => {
      const mine = await createWorkspaceWithMembers(t);
      const theirs = await createWorkspaceWithMembers(t);
      const foreign = await invite(theirs, uniqueEmail());
      for (const id of [randomUUID(), foreign.invitation.id]) {
        const res = await t
          .delete(invitationsUrl(mine.workspace.id, id), { token: mine.owner.token })
          .expect(404);
        expectError(res, 404, ErrorCode.NOT_FOUND);
      }
      expect(await statusOf(foreign.invitation.id)).toBe('PENDING');
    });

    it('answers 403 to a MEMBER and 404 to a non-member', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const { invitation } = await invite(fixture, uniqueEmail());
      const url = invitationsUrl(fixture.workspace.id, invitation.id);
      expectError(
        await t.delete(url, { token: fixture.members[0]?.token }),
        403,
        ErrorCode.FORBIDDEN,
      );
      expectError(await t.delete(url, { token: fixture.outsider.token }), 404, ErrorCode.NOT_FOUND);
      expect(await statusOf(invitation.id)).toBe('PENDING');
    });
  });

  describe('GET /invitations (US-WS-02 AC2)', () => {
    it('lists the pending invitations addressed to my e-mail with the workspace name', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const other = await createWorkspaceWithMembers(t);
      const me = await createActor(t);
      const someoneElse = await createActor(t);
      const mineA = await invite(fixture, me.email, 'ADMIN');
      const mineB = await invite(other, me.email);
      await invite(fixture, someoneElse.email);
      const declined = await invite(await createWorkspaceWithMembers(t), me.email);
      await t
        .post(`/invitations/${declined.invitation.id}/decline`, undefined, { token: me.token })
        .expect(204);
      await t.prisma.workspaceInvitation.update({
        where: { id: mineA.invitation.id },
        data: { createdAt: new Date(Date.now() - DAY_MS) },
      });

      const res = await t.get('/invitations', { token: me.token }).expect(200);
      const list = (res.body as unknown[]).map((item) => myInvitationDtoSchema.parse(item));
      expect(list.map((item) => item.id)).toEqual([mineB.invitation.id, mineA.invitation.id]);
      expect(list[1]).toMatchObject({ role: 'ADMIN', workspace: { id: fixture.workspace.id } });
      expect(list[0]?.workspace.id).toBe(other.workspace.id);
    });

    it('answers an empty array when nothing is pending and 401 without a token', async () => {
      const me = await createActor(t);
      const res = await t.get('/invitations', { token: me.token }).expect(200);
      expect(res.body).toEqual([]);
      expectError(await t.get('/invitations'), 401, ErrorCode.UNAUTHORIZED);
    });
  });

  describe('GET /invitations/by-token/:token', () => {
    it('shows the masked e-mail and emailMatches=true to the invited user', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const invitee = await createActor(t, { email: 'john.doe@example.test' });
      const { inviteUrl, invitation } = await invite(fixture, invitee.email, 'ADMIN');

      const res = await t
        .get(`/invitations/by-token/${tokenOf(inviteUrl)}`, { token: invitee.token })
        .expect(200);
      const preview = invitationPreviewDtoSchema.parse(res.body);
      expect(preview).toMatchObject({
        id: invitation.id,
        workspace: { id: fixture.workspace.id, name: fixture.workspace.name },
        invitedBy: { id: fixture.owner.id },
        emailMasked: 'j***@example.test',
        emailMatches: true,
        role: 'ADMIN',
        status: 'PENDING',
      });
      expect(JSON.stringify(res.body)).not.toContain('john.doe');
    });

    it('lets a non-member with another e-mail look, with emailMatches=false (no 404, no 403)', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const { inviteUrl } = await invite(fixture, uniqueEmail());
      const res = await t
        .get(`/invitations/by-token/${tokenOf(inviteUrl)}`, { token: fixture.outsider.token })
        .expect(200);
      expect(invitationPreviewDtoSchema.parse(res.body).emailMatches).toBe(false);
    });

    it('reports status EXPIRED for an expired invitation and settles the row', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const invitee = await createActor(t);
      const { inviteUrl, invitation } = await invite(fixture, invitee.email);
      await expire(invitation.id);
      const res = await t
        .get(`/invitations/by-token/${tokenOf(inviteUrl)}`, { token: invitee.token })
        .expect(200);
      expect(res.body.status).toBe('EXPIRED');
      expect(await statusOf(invitation.id)).toBe('EXPIRED');
    });

    it('reports the final status of a revoked invitation', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const { inviteUrl, invitation } = await invite(fixture, uniqueEmail());
      await t
        .delete(invitationsUrl(fixture.workspace.id, invitation.id), { token: fixture.owner.token })
        .expect(204);
      const res = await t
        .get(`/invitations/by-token/${tokenOf(inviteUrl)}`, { token: fixture.outsider.token })
        .expect(200);
      expect(res.body.status).toBe('REVOKED');
    });

    it('answers 404 for a wrong token, 400 for a malformed one and 401 without a session', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const wrong = await t
        .get(`/invitations/by-token/${'A'.repeat(43)}`, { token: fixture.outsider.token })
        .expect(404);
      expectError(wrong, 404, ErrorCode.NOT_FOUND);
      const malformed = await t
        .get('/invitations/by-token/short', { token: fixture.outsider.token })
        .expect(400);
      expectError(malformed, 400, ErrorCode.VALIDATION_ERROR);
      expectError(
        await t.get(`/invitations/by-token/${'A'.repeat(43)}`),
        401,
        ErrorCode.UNAUTHORIZED,
      );
    });
  });

  describe('POST /invitations/:invitationId/accept (US-WS-05)', () => {
    it('makes the invited user a member with the invited role and returns the workspace (AC2)', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const invitee = await createActor(t);
      const { invitation } = await invite(fixture, invitee.email, 'ADMIN');

      const res = await t
        .post(`/invitations/${invitation.id}/accept`, undefined, { token: invitee.token })
        .expect(200);
      expect(workspaceDtoSchema.parse(res.body)).toMatchObject({
        id: fixture.workspace.id,
        myRole: 'ADMIN',
        memberCount: 4,
      });
      expect(await statusOf(invitation.id)).toBe('ACCEPTED');
      const row = await t.prisma.workspaceInvitation.findUniqueOrThrow({
        where: { id: invitation.id },
      });
      expect(row.respondedAt).not.toBeNull();
      const member = await t.prisma.workspaceMember.findUniqueOrThrow({
        where: { workspaceId_userId: { workspaceId: fixture.workspace.id, userId: invitee.id } },
      });
      expect(member.role).toBe('ADMIN');
      await t.get(`/workspaces/${fixture.workspace.id}`, { token: invitee.token }).expect(200);
    });

    it('works for a user who registers after being invited, e-mail typed in another case', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const { invitation } = await invite(fixture, 'late.joiner@example.test');
      const registered = await t
        .post('/auth/register', {
          name: 'Late',
          email: 'LATE.Joiner@example.test',
          password: 'Passw0rd-e2e',
        })
        .expect(201);
      const res = await t
        .post(`/invitations/${invitation.id}/accept`, undefined, {
          token: registered.body.accessToken,
        })
        .expect(200);
      expect(res.body).toMatchObject({ id: fixture.workspace.id, myRole: 'MEMBER' });
    });

    it('matches the e-mail case-insensitively even when the stored invitation has upper-case letters', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const invitee = await createActor(t, { email: 'case@example.test' });
      const { invitation } = await invite(fixture, invitee.email);
      await t.prisma.workspaceInvitation.update({
        where: { id: invitation.id },
        data: { email: 'CASE@Example.Test' },
      });
      await t
        .post(`/invitations/${invitation.id}/accept`, undefined, { token: invitee.token })
        .expect(200);
    });

    it('answers 403 INVITATION_EMAIL_MISMATCH for another account, even a workspace member (AC3)', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const { invitation } = await invite(fixture, uniqueEmail());
      for (const actor of [fixture.outsider, fixture.owner, fixture.members[0] as Actor]) {
        const res = await t
          .post(`/invitations/${invitation.id}/accept`, undefined, { token: actor.token })
          .expect(403);
        expectError(res, 403, ErrorCode.INVITATION_EMAIL_MISMATCH);
      }
      expect(await statusOf(invitation.id)).toBe('PENDING');
      expect(
        await t.prisma.workspaceMember.count({ where: { workspaceId: fixture.workspace.id } }),
      ).toBe(3);
    });

    it('answers 409 INVITATION_INVALID_STATE on a second accept, and after decline or revoke (AC4)', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const invitee = await createActor(t);

      const accepted = await invite(fixture, invitee.email);
      await t
        .post(`/invitations/${accepted.invitation.id}/accept`, undefined, { token: invitee.token })
        .expect(200);
      const second = await t
        .post(`/invitations/${accepted.invitation.id}/accept`, undefined, { token: invitee.token })
        .expect(409);
      expectError(second, 409, ErrorCode.INVITATION_INVALID_STATE);

      const other = await createWorkspaceWithMembers(t);
      const declined = await invite(other, invitee.email);
      await t
        .post(`/invitations/${declined.invitation.id}/decline`, undefined, { token: invitee.token })
        .expect(204);
      expectError(
        await t.post(`/invitations/${declined.invitation.id}/accept`, undefined, {
          token: invitee.token,
        }),
        409,
        ErrorCode.INVITATION_INVALID_STATE,
      );

      const third = await createWorkspaceWithMembers(t);
      const revoked = await invite(third, invitee.email);
      await t
        .delete(invitationsUrl(third.workspace.id, revoked.invitation.id), {
          token: third.owner.token,
        })
        .expect(204);
      expectError(
        await t.post(`/invitations/${revoked.invitation.id}/accept`, undefined, {
          token: invitee.token,
        }),
        409,
        ErrorCode.INVITATION_INVALID_STATE,
      );
    });

    it('answers 409 INVITATION_INVALID_STATE for an expired invitation and settles it as EXPIRED', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const invitee = await createActor(t);
      const { invitation } = await invite(fixture, invitee.email);
      await expire(invitation.id);

      const res = await t
        .post(`/invitations/${invitation.id}/accept`, undefined, { token: invitee.token })
        .expect(409);
      expectError(res, 409, ErrorCode.INVITATION_INVALID_STATE);
      expect(await statusOf(invitation.id)).toBe('EXPIRED');
      expect(await t.prisma.workspaceMember.count({ where: { userId: invitee.id } })).toBe(0);
    });

    it('answers 409 ALREADY_MEMBER when the user joined by other means in the meantime', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const invitee = await createActor(t);
      const { invitation } = await invite(fixture, invitee.email, 'ADMIN');
      await addMember(t.prisma, fixture.workspace.id, invitee.id, 'MEMBER');

      const res = await t
        .post(`/invitations/${invitation.id}/accept`, undefined, { token: invitee.token })
        .expect(409);
      expectError(res, 409, ErrorCode.ALREADY_MEMBER);
      expect(await statusOf(invitation.id)).toBe('PENDING');
      expect(await t.prisma.workspaceMember.count({ where: { userId: invitee.id } })).toBe(1);
    });

    it('lets exactly one of two parallel accepts win (the unique membership key is mapped to a 409)', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const invitee = await createActor(t);
      const { invitation } = await invite(fixture, invitee.email);
      const accept = () =>
        t.post(`/invitations/${invitation.id}/accept`, undefined, { token: invitee.token });

      const results = await Promise.all([accept(), accept()]);
      expect(results.map((res) => res.status).sort()).toEqual([200, 409]);
      const loser = results.find((res) => res.status === 409);
      expect([ErrorCode.INVITATION_INVALID_STATE, ErrorCode.ALREADY_MEMBER]).toContain(
        loser?.body.error.code,
      );
      expect(await t.prisma.workspaceMember.count({ where: { userId: invitee.id } })).toBe(1);
    });

    it('answers 404 for an unknown invitation and 401 without a token', async () => {
      const me = await createActor(t);
      expectError(
        await t.post(`/invitations/${randomUUID()}/accept`, undefined, { token: me.token }),
        404,
        ErrorCode.NOT_FOUND,
      );
      expectError(await t.post(`/invitations/${randomUUID()}/accept`), 401, ErrorCode.UNAUTHORIZED);
      expectError(
        await t.post('/invitations/not-a-uuid/accept', undefined, { token: me.token }),
        400,
        ErrorCode.VALIDATION_ERROR,
      );
    });
  });

  describe('POST /invitations/:invitationId/decline (US-WS-05 AC5)', () => {
    it('answers 204, marks the invitation DECLINED and removes it from my list', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const invitee = await createActor(t);
      const { invitation } = await invite(fixture, invitee.email);

      await t
        .post(`/invitations/${invitation.id}/decline`, undefined, { token: invitee.token })
        .expect(204);
      expect(await statusOf(invitation.id)).toBe('DECLINED');
      const mine = await t.get('/invitations', { token: invitee.token }).expect(200);
      expect(mine.body).toEqual([]);
      expect(await t.prisma.workspaceMember.count({ where: { userId: invitee.id } })).toBe(0);
      // The owner may invite the same person again.
      await invite(fixture, invitee.email);
    });

    it('answers 403 INVITATION_EMAIL_MISMATCH for another account and leaves the invitation pending', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const { invitation } = await invite(fixture, uniqueEmail());
      const res = await t
        .post(`/invitations/${invitation.id}/decline`, undefined, { token: fixture.outsider.token })
        .expect(403);
      expectError(res, 403, ErrorCode.INVITATION_EMAIL_MISMATCH);
      expect(await statusOf(invitation.id)).toBe('PENDING');
    });

    it('answers 409 INVITATION_INVALID_STATE when declined twice or when expired, and 404 when unknown', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const invitee = await createActor(t);
      const first = await invite(fixture, invitee.email);
      await t
        .post(`/invitations/${first.invitation.id}/decline`, undefined, { token: invitee.token })
        .expect(204);
      expectError(
        await t.post(`/invitations/${first.invitation.id}/decline`, undefined, {
          token: invitee.token,
        }),
        409,
        ErrorCode.INVITATION_INVALID_STATE,
      );

      const second = await invite(fixture, invitee.email);
      await expire(second.invitation.id);
      expectError(
        await t.post(`/invitations/${second.invitation.id}/decline`, undefined, {
          token: invitee.token,
        }),
        409,
        ErrorCode.INVITATION_INVALID_STATE,
      );
      expect(await statusOf(second.invitation.id)).toBe('EXPIRED');

      expectError(
        await t.post(`/invitations/${randomUUID()}/decline`, undefined, { token: invitee.token }),
        404,
        ErrorCode.NOT_FOUND,
      );
    });
  });

  describe('database invariants behind the API (spec 7.4)', () => {
    it('the partial unique index rejects a second PENDING invitation for the same workspace and e-mail with P2002', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const email = uniqueEmail();
      const first = await invite(fixture, email);
      const duplicate = {
        workspaceId: fixture.workspace.id,
        email,
        role: 'MEMBER' as const,
        tokenHash: hashInvitationToken(randomUUID()),
        invitedById: fixture.owner.id,
        expiresAt: new Date(Date.now() + DAY_MS),
      };
      await expect(t.prisma.workspaceInvitation.create({ data: duplicate })).rejects.toMatchObject({
        code: 'P2002',
      });

      // Settled rows do not count: after revoking, a new PENDING row is accepted by the index.
      await t.prisma.workspaceInvitation.update({
        where: { id: first.invitation.id },
        data: { status: 'REVOKED' },
      });
      await expect(t.prisma.workspaceInvitation.create({ data: duplicate })).resolves.toMatchObject(
        { status: 'PENDING' },
      );
    });

    it('token hashes are unique', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const hash = hashInvitationToken('shared-token');
      const base = {
        workspaceId: fixture.workspace.id,
        role: 'MEMBER' as const,
        tokenHash: hash,
        expiresAt: new Date(Date.now() + DAY_MS),
      };
      await t.prisma.workspaceInvitation.create({ data: { ...base, email: uniqueEmail() } });
      await expect(
        t.prisma.workspaceInvitation.create({ data: { ...base, email: uniqueEmail() } }),
      ).rejects.toMatchObject({ code: 'P2002' });
    });

    it('deleting the inviter keeps the invitation with invitedBy = null (ON DELETE SET NULL)', async () => {
      const fixture = await createWorkspaceWithMembers(t);
      const { invitation } = await invite(
        fixture,
        uniqueEmail(),
        'MEMBER',
        fixture.admins[0] as Actor,
      );
      await t.prisma.user.delete({ where: { id: fixture.admins[0]?.id } });
      const res = await t
        .get(invitationsUrl(fixture.workspace.id), { token: fixture.owner.token })
        .expect(200);
      expect(res.body).toEqual([expect.objectContaining({ id: invitation.id, invitedBy: null })]);
    });
  });

  describe('rate limit (spec 10.1 S8)', () => {
    let limited: TestApp;

    beforeAll(async () => {
      limited = await createTestApp({ env: { THROTTLE_INVITE_PER_MIN: '2' } });
    });
    afterAll(() => limited.close());

    it('answers 429 RATE_LIMITED per user; another admin is not affected', async () => {
      const fixture = await createWorkspaceWithMembers(limited);
      const send = (by: Actor) =>
        limited.post(
          invitationsUrl(fixture.workspace.id),
          { email: uniqueEmail(), role: 'MEMBER' },
          { token: by.token },
        );
      expect((await send(fixture.owner)).status).toBe(201);
      expect((await send(fixture.owner)).status).toBe(201);
      const res = await send(fixture.owner);
      expectError(res, 429, ErrorCode.RATE_LIMITED);
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
      expect(await limited.prisma.workspaceInvitation.count()).toBe(2);

      expect((await send(fixture.admins[0] as Actor)).status).toBe(201);
    });
  });
});
