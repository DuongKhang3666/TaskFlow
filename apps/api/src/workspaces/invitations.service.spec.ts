import { ErrorCode, type Role } from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import type { MutationContext } from '../common/decorators/mutation-context';
import { AppError } from '../common/errors/app-error';
import type { AppConfig } from '../config/app-config';
import type { DomainEvents } from '../events/domain-events.service';
import type { PrismaService } from '../prisma/prisma.service';
import { hashInvitationToken } from './invitation-token';
import { InvitationsService } from './invitations.service';

const WS = '22222222-2222-4222-8222-222222222222';
const ACTOR = '11111111-1111-4111-8111-111111111111';
const INVITATION = '33333333-3333-4333-8333-333333333333';
const CTX: MutationContext = {
  actorId: ACTOR,
  clientMutationId: '77777777-7777-4777-8777-777777777777',
  requestId: 'req-1',
};
const NOW = new Date('2026-12-12T10:00:00.000Z');
const DAY_MS = 86_400_000;

const INVITER = { id: ACTOR, name: 'Olive', avatarUrl: null };

function invitationRow(overrides: Record<string, unknown> = {}) {
  return {
    id: INVITATION,
    workspaceId: WS,
    email: 'bob@x.co',
    role: 'MEMBER',
    status: 'PENDING',
    expiresAt: new Date(NOW.getTime() + 3 * DAY_MS),
    createdAt: NOW,
    invitedBy: INVITER,
    ...overrides,
  };
}

function setup(actorRole: Role = 'OWNER', webUrl = 'http://localhost:5173') {
  const order: string[] = [];
  const prisma = {
    user: { findUnique: jest.fn() },
    workspace: { findUniqueOrThrow: jest.fn() },
    workspaceMember: { findFirst: jest.fn(), findUnique: jest.fn(), create: jest.fn() },
    workspaceInvitation: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
    },
    $transaction: jest.fn(),
  };
  prisma.workspaceInvitation.updateMany.mockResolvedValue({ count: 0 });
  prisma.$transaction.mockImplementation(async (fn: (tx: typeof prisma) => unknown) => {
    order.push('tx:start');
    const result = await fn(prisma);
    order.push('tx:end');
    return result;
  });
  const events = { emit: jest.fn((name: string) => order.push(`emit:${name}`)) };
  const access = new AccessService(prisma as unknown as PrismaService);
  jest
    .spyOn(access, 'forWorkspace')
    .mockResolvedValue({ userId: ACTOR, workspaceId: WS, role: actorRole, boardId: null });
  const config = { env: { WEB_URL: webUrl } } as unknown as AppConfig;
  const service = new InvitationsService(
    prisma as unknown as PrismaService,
    access,
    events as unknown as DomainEvents,
    config,
  );
  return { service, prisma, events, order, access };
}

async function failure(promise: Promise<unknown>): Promise<AppError | null> {
  try {
    await promise;
    return null;
  } catch (error) {
    if (error instanceof AppError) {
      return error;
    }
    throw error;
  }
}

function uniqueViolation(): Error {
  const error = new Error('Unique constraint failed');
  error.name = 'PrismaClientKnownRequestError';
  (error as Error & { code: string }).code = 'P2002';
  return error;
}

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
});
afterEach(() => {
  jest.useRealTimers();
});

describe('InvitationsService.create', () => {
  function arrange(prisma: ReturnType<typeof setup>['prisma']) {
    prisma.workspaceMember.findFirst.mockResolvedValue(null);
    prisma.workspaceInvitation.findFirst.mockResolvedValue(null);
    prisma.workspaceInvitation.create.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) =>
        invitationRow({ email: data.email, role: data.role, workspace: { name: 'Team' } }),
    );
  }

  it('creates a 7-day PENDING invitation, stores only the token hash and returns the link', async () => {
    const { service, prisma, events, order } = setup('OWNER');
    arrange(prisma);

    const result = await service.create(CTX, WS, { email: 'bob@x.co', role: 'MEMBER' });

    const [{ data }] = prisma.workspaceInvitation.create.mock.calls[0] as [
      { data: Record<string, unknown> },
    ];
    const token = result.inviteUrl.replace('http://localhost:5173/invite/', '');
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(data).toEqual({
      workspaceId: WS,
      email: 'bob@x.co',
      role: 'MEMBER',
      tokenHash: hashInvitationToken(token),
      invitedById: ACTOR,
      expiresAt: new Date(NOW.getTime() + 7 * DAY_MS),
    });
    expect(JSON.stringify(data)).not.toContain(token);
    expect(result.invitation).toMatchObject({
      id: INVITATION,
      workspaceId: WS,
      role: 'MEMBER',
      status: 'PENDING',
      invitedBy: INVITER,
    });

    expect(events.emit).toHaveBeenCalledWith(
      'invitation.created',
      expect.objectContaining({
        workspaceId: WS,
        boardId: null,
        actorId: ACTOR,
        clientMutationId: CTX.clientMutationId,
        invitation: result.invitation,
        workspaceName: 'Team',
        inviterName: 'Olive',
        role: 'MEMBER',
      }),
    );
    expect(order.at(-2)).toBe('tx:end');
    expect(order.at(-1)).toBe('emit:invitation.created');
  });

  it('does not put a double slash in the link when WEB_URL ends with one', async () => {
    const { service, prisma } = setup('OWNER', 'https://app.example.com/');
    arrange(prisma);
    const { inviteUrl } = await service.create(CTX, WS, { email: 'bob@x.co', role: 'MEMBER' });
    expect(inviteUrl.startsWith('https://app.example.com/invite/')).toBe(true);
  });

  it('settles expired PENDING invitations of that e-mail before checking for duplicates', async () => {
    const { service, prisma } = setup('OWNER');
    arrange(prisma);
    const calls: string[] = [];
    prisma.workspaceInvitation.updateMany.mockImplementation(async () => {
      calls.push('expire');
      return { count: 1 };
    });
    prisma.workspaceInvitation.findFirst.mockImplementation(async () => {
      calls.push('check-pending');
      return null;
    });
    await service.create(CTX, WS, { email: 'bob@x.co', role: 'MEMBER' });
    expect(calls).toEqual(['expire', 'check-pending']);
    expect(prisma.workspaceInvitation.updateMany).toHaveBeenCalledWith({
      where: { workspaceId: WS, email: 'bob@x.co', status: 'PENDING', expiresAt: { lt: NOW } },
      data: { status: 'EXPIRED' },
    });
  });

  it('lets an ADMIN invite a MEMBER but answers 403 for ADMIN (spec 3.2 rows 5-6)', async () => {
    const { service, prisma } = setup('ADMIN');
    arrange(prisma);
    await expect(
      service.create(CTX, WS, { email: 'bob@x.co', role: 'MEMBER' }),
    ).resolves.toBeDefined();
    const error = await failure(service.create(CTX, WS, { email: 'bob@x.co', role: 'ADMIN' }));
    expect(error?.code).toBe(ErrorCode.FORBIDDEN);
    expect(prisma.workspaceInvitation.create).toHaveBeenCalledTimes(1);
  });

  it('lets the OWNER invite an ADMIN', async () => {
    const { service, prisma } = setup('OWNER');
    arrange(prisma);
    const { invitation } = await service.create(CTX, WS, { email: 'bob@x.co', role: 'ADMIN' });
    expect(invitation.role).toBe('ADMIN');
  });

  it.each<[Role, 'ADMIN' | 'MEMBER']>([
    ['MEMBER', 'MEMBER'],
    ['MEMBER', 'ADMIN'],
  ])('forbids a %s from inviting a %s', async (actorRole, role) => {
    const { service, prisma, events } = setup(actorRole);
    arrange(prisma);
    expect((await failure(service.create(CTX, WS, { email: 'bob@x.co', role })))?.code).toBe(
      ErrorCode.FORBIDDEN,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 409 ALREADY_MEMBER when the e-mail belongs to a member', async () => {
    const { service, prisma, events } = setup('OWNER');
    arrange(prisma);
    prisma.workspaceMember.findFirst.mockResolvedValue({ userId: 'someone' });
    const error = await failure(service.create(CTX, WS, { email: 'bob@x.co', role: 'MEMBER' }));
    expect(error?.code).toBe(ErrorCode.ALREADY_MEMBER);
    expect(error?.status).toBe(409);
    expect(prisma.workspaceMember.findFirst).toHaveBeenCalledWith({
      where: { workspaceId: WS, user: { email: 'bob@x.co' } },
      select: { userId: true },
    });
    expect(prisma.workspaceInvitation.create).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 409 INVITATION_PENDING_EXISTS when a live PENDING invitation exists', async () => {
    const { service, prisma, events } = setup('OWNER');
    arrange(prisma);
    prisma.workspaceInvitation.findFirst.mockResolvedValue({ id: 'x' });
    const error = await failure(service.create(CTX, WS, { email: 'bob@x.co', role: 'MEMBER' }));
    expect(error?.code).toBe(ErrorCode.INVITATION_PENDING_EXISTS);
    expect(prisma.workspaceInvitation.create).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('maps a lost race (partial unique index, P2002) to 409 INVITATION_PENDING_EXISTS', async () => {
    const { service, prisma, events } = setup('OWNER');
    arrange(prisma);
    prisma.workspaceInvitation.create.mockRejectedValue(uniqueViolation());
    const error = await failure(service.create(CTX, WS, { email: 'bob@x.co', role: 'MEMBER' }));
    expect(error?.code).toBe(ErrorCode.INVITATION_PENDING_EXISTS);
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('lets unknown database errors through untouched', async () => {
    const { service, prisma } = setup('OWNER');
    arrange(prisma);
    prisma.workspaceInvitation.create.mockRejectedValue(new Error('db down'));
    await expect(service.create(CTX, WS, { email: 'bob@x.co', role: 'MEMBER' })).rejects.toThrow(
      'db down',
    );
  });
});

describe('InvitationsService.listPending', () => {
  it('lists PENDING invitations for OWNER/ADMIN after settling expired ones', async () => {
    const { service, prisma } = setup('ADMIN');
    prisma.workspaceInvitation.findMany.mockResolvedValue([invitationRow()]);
    const list = await service.listPending(ACTOR, WS);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: INVITATION, status: 'PENDING', role: 'MEMBER' });
    expect(prisma.workspaceInvitation.updateMany).toHaveBeenCalledWith({
      where: { workspaceId: WS, status: 'PENDING', expiresAt: { lt: NOW } },
      data: { status: 'EXPIRED' },
    });
    expect(prisma.workspaceInvitation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { workspaceId: WS, status: 'PENDING' } }),
    );
  });

  it('forbids MEMBER (403)', async () => {
    const { service, prisma } = setup('MEMBER');
    expect((await failure(service.listPending(ACTOR, WS)))?.code).toBe(ErrorCode.FORBIDDEN);
    expect(prisma.workspaceInvitation.findMany).not.toHaveBeenCalled();
  });
});

describe('InvitationsService.revoke', () => {
  it('sets REVOKED + respondedAt for a pending invitation of this workspace', async () => {
    const { service, prisma } = setup('ADMIN');
    prisma.workspaceInvitation.findFirst.mockResolvedValue({ id: INVITATION });
    prisma.workspaceInvitation.updateMany
      .mockResolvedValueOnce({ count: 0 }) // lazy expiry
      .mockResolvedValueOnce({ count: 1 });
    await service.revoke(CTX, WS, INVITATION);
    expect(prisma.workspaceInvitation.findFirst).toHaveBeenCalledWith({
      where: { id: INVITATION, workspaceId: WS },
      select: { id: true },
    });
    expect(prisma.workspaceInvitation.updateMany).toHaveBeenLastCalledWith({
      where: { id: INVITATION, workspaceId: WS, status: 'PENDING' },
      data: { status: 'REVOKED', respondedAt: NOW },
    });
  });

  it('forbids MEMBER (403) before anything else', async () => {
    const { service, prisma } = setup('MEMBER');
    expect((await failure(service.revoke(CTX, WS, INVITATION)))?.code).toBe(ErrorCode.FORBIDDEN);
    expect(prisma.workspaceInvitation.findFirst).not.toHaveBeenCalled();
  });

  it('answers 404 when the invitation is not in this workspace', async () => {
    const { service, prisma } = setup('OWNER');
    prisma.workspaceInvitation.findFirst.mockResolvedValue(null);
    expect((await failure(service.revoke(CTX, WS, INVITATION)))?.code).toBe(ErrorCode.NOT_FOUND);
  });

  it('answers 409 INVITATION_INVALID_STATE when it is no longer PENDING (or just expired)', async () => {
    const { service, prisma } = setup('OWNER');
    prisma.workspaceInvitation.findFirst.mockResolvedValue({ id: INVITATION });
    prisma.workspaceInvitation.updateMany.mockResolvedValue({ count: 0 });
    expect((await failure(service.revoke(CTX, WS, INVITATION)))?.code).toBe(
      ErrorCode.INVITATION_INVALID_STATE,
    );
  });
});

describe('InvitationsService.listMine', () => {
  it('returns my pending invitations with the workspace, matching my e-mail case-insensitively', async () => {
    const { service, prisma } = setup();
    prisma.user.findUnique.mockResolvedValue({ email: 'Bob@X.co' });
    prisma.workspaceInvitation.findMany.mockResolvedValue([
      { ...invitationRow(), workspace: { id: WS, name: 'Team' } },
    ]);
    const list = await service.listMine(ACTOR);
    expect(list).toEqual([
      expect.objectContaining({ id: INVITATION, workspace: { id: WS, name: 'Team' } }),
    ]);
    expect(prisma.workspaceInvitation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { email: 'bob@x.co', status: 'PENDING' } }),
    );
    expect(prisma.workspaceInvitation.updateMany).toHaveBeenCalledWith({
      where: { email: 'bob@x.co', status: 'PENDING', expiresAt: { lt: NOW } },
      data: { status: 'EXPIRED' },
    });
  });
});

describe('InvitationsService.previewByToken', () => {
  const TOKEN = 'T'.repeat(43);

  function row(overrides: Record<string, unknown> = {}) {
    return {
      id: INVITATION,
      email: 'bob@x.co',
      role: 'ADMIN',
      status: 'PENDING',
      expiresAt: new Date(NOW.getTime() + DAY_MS),
      workspace: { id: WS, name: 'Team' },
      invitedBy: INVITER,
      ...overrides,
    };
  }

  it('looks the invitation up by the token hash and masks the e-mail', async () => {
    const { service, prisma } = setup();
    prisma.user.findUnique.mockResolvedValue({ email: 'someone@else.co' });
    prisma.workspaceInvitation.findUnique.mockResolvedValue(row());
    const preview = await service.previewByToken(ACTOR, TOKEN);
    expect(prisma.workspaceInvitation.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tokenHash: hashInvitationToken(TOKEN) } }),
    );
    expect(preview).toEqual({
      id: INVITATION,
      workspace: { id: WS, name: 'Team' },
      invitedBy: INVITER,
      emailMasked: 'b***@x.co',
      emailMatches: false,
      role: 'ADMIN',
      status: 'PENDING',
      expiresAt: new Date(NOW.getTime() + DAY_MS).toISOString(),
    });
    expect(JSON.stringify(preview)).not.toContain('bob@x.co');
  });

  it('reports emailMatches ignoring case', async () => {
    const { service, prisma } = setup();
    prisma.user.findUnique.mockResolvedValue({ email: 'BOB@x.CO' });
    prisma.workspaceInvitation.findUnique.mockResolvedValue(row());
    await expect(service.previewByToken(ACTOR, TOKEN)).resolves.toMatchObject({
      emailMatches: true,
    });
  });

  it('answers 404 for an unknown token', async () => {
    const { service, prisma } = setup();
    prisma.user.findUnique.mockResolvedValue({ email: 'bob@x.co' });
    prisma.workspaceInvitation.findUnique.mockResolvedValue(null);
    expect((await failure(service.previewByToken(ACTOR, TOKEN)))?.code).toBe(ErrorCode.NOT_FOUND);
  });

  it('reports EXPIRED and settles the row when PENDING is past expiresAt', async () => {
    const { service, prisma } = setup();
    prisma.user.findUnique.mockResolvedValue({ email: 'bob@x.co' });
    prisma.workspaceInvitation.findUnique.mockResolvedValue(
      row({ expiresAt: new Date(NOW.getTime() - 1000) }),
    );
    await expect(service.previewByToken(ACTOR, TOKEN)).resolves.toMatchObject({
      status: 'EXPIRED',
    });
    expect(prisma.workspaceInvitation.updateMany).toHaveBeenCalledWith({
      where: { id: INVITATION, status: 'PENDING', expiresAt: { lt: NOW } },
      data: { status: 'EXPIRED' },
    });
  });

  it('reports the stored status of non-pending invitations', async () => {
    const { service, prisma } = setup();
    prisma.user.findUnique.mockResolvedValue({ email: 'bob@x.co' });
    prisma.workspaceInvitation.findUnique.mockResolvedValue(row({ status: 'ACCEPTED' }));
    await expect(service.previewByToken(ACTOR, TOKEN)).resolves.toMatchObject({
      status: 'ACCEPTED',
    });
    expect(prisma.workspaceInvitation.updateMany).not.toHaveBeenCalled();
  });
});

describe('InvitationsService.accept', () => {
  const MEMBER_ROW = {
    role: 'MEMBER',
    joinedAt: NOW,
    user: { id: ACTOR, name: 'Bob', avatarUrl: null, email: 'bob@x.co' },
  };

  function arrange(prisma: ReturnType<typeof setup>['prisma'], invitation = invitationRow()) {
    prisma.user.findUnique.mockResolvedValue({ email: 'bob@x.co' });
    prisma.workspaceInvitation.findUnique.mockResolvedValue(invitation);
    prisma.workspaceMember.findUnique.mockResolvedValue(null);
    prisma.workspaceInvitation.updateMany.mockResolvedValue({ count: 1 });
    prisma.workspaceMember.create.mockResolvedValue(MEMBER_ROW);
    prisma.workspace.findUniqueOrThrow.mockResolvedValue({
      id: WS,
      name: 'Team',
      description: null,
      createdAt: NOW,
      updatedAt: NOW,
      _count: { members: 4 },
    });
  }

  it('joins with the invitation role, marks it ACCEPTED and emits workspace.member_added after commit', async () => {
    const { service, prisma, events, order } = setup();
    arrange(prisma);

    const workspace = await service.accept(CTX, INVITATION);

    expect(workspace).toMatchObject({ id: WS, name: 'Team', myRole: 'MEMBER', memberCount: 4 });
    expect(prisma.workspaceInvitation.updateMany).toHaveBeenCalledWith({
      where: { id: INVITATION, status: 'PENDING', expiresAt: { gt: NOW } },
      data: { status: 'ACCEPTED', respondedAt: NOW },
    });
    expect(prisma.workspaceMember.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: { workspaceId: WS, userId: ACTOR, role: 'MEMBER' } }),
    );
    expect(events.emit).toHaveBeenCalledWith(
      'workspace.member_added',
      expect.objectContaining({
        workspaceId: WS,
        boardId: null,
        actorId: ACTOR,
        member: {
          user: { id: ACTOR, name: 'Bob', avatarUrl: null, email: 'bob@x.co' },
          role: 'MEMBER',
          joinedAt: NOW.toISOString(),
        },
      }),
    );
    expect(order).toEqual(['tx:start', 'tx:end', 'emit:workspace.member_added']);
  });

  it('matches the e-mail case-insensitively (US-WS-05 AC2)', async () => {
    const { service, prisma } = setup();
    arrange(prisma, invitationRow({ email: 'bob@x.co' }));
    prisma.user.findUnique.mockResolvedValue({ email: 'BOB@X.CO' });
    await expect(service.accept(CTX, INVITATION)).resolves.toBeDefined();
  });

  it('answers 404 for an unknown invitation id', async () => {
    const { service, prisma } = setup();
    arrange(prisma);
    prisma.workspaceInvitation.findUnique.mockResolvedValue(null);
    expect((await failure(service.accept(CTX, INVITATION)))?.code).toBe(ErrorCode.NOT_FOUND);
  });

  it('answers 403 INVITATION_EMAIL_MISMATCH for somebody else, whatever the state', async () => {
    const { service, prisma, events } = setup();
    arrange(prisma, invitationRow({ status: 'ACCEPTED' }));
    prisma.user.findUnique.mockResolvedValue({ email: 'mallory@x.co' });
    const error = await failure(service.accept(CTX, INVITATION));
    expect(error?.code).toBe(ErrorCode.INVITATION_EMAIL_MISMATCH);
    expect(error?.status).toBe(403);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.workspaceMember.create).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it.each(['ACCEPTED', 'DECLINED', 'REVOKED', 'EXPIRED'])(
    'answers 409 INVITATION_INVALID_STATE for %s',
    async (status) => {
      const { service, prisma, events } = setup();
      arrange(prisma, invitationRow({ status }));
      const error = await failure(service.accept(CTX, INVITATION));
      expect(error?.code).toBe(ErrorCode.INVITATION_INVALID_STATE);
      expect(error?.status).toBe(409);
      expect(prisma.workspaceMember.create).not.toHaveBeenCalled();
      expect(events.emit).not.toHaveBeenCalled();
    },
  );

  it('answers 409 INVITATION_INVALID_STATE for an expired PENDING one and settles it to EXPIRED', async () => {
    const { service, prisma, events } = setup();
    arrange(prisma, invitationRow({ expiresAt: new Date(NOW.getTime() - 1) }));
    const error = await failure(service.accept(CTX, INVITATION));
    expect(error?.code).toBe(ErrorCode.INVITATION_INVALID_STATE);
    expect(prisma.workspaceInvitation.updateMany).toHaveBeenCalledWith({
      where: { id: INVITATION, status: 'PENDING', expiresAt: { lt: NOW } },
      data: { status: 'EXPIRED' },
    });
    expect(prisma.workspaceMember.create).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 409 ALREADY_MEMBER and leaves the invitation untouched', async () => {
    const { service, prisma, events } = setup();
    arrange(prisma);
    prisma.workspaceMember.findUnique.mockResolvedValue({ userId: ACTOR });
    const error = await failure(service.accept(CTX, INVITATION));
    expect(error?.code).toBe(ErrorCode.ALREADY_MEMBER);
    expect(prisma.workspaceInvitation.updateMany).not.toHaveBeenCalled();
    expect(prisma.workspaceMember.create).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 409 INVITATION_INVALID_STATE when a concurrent request already claimed it', async () => {
    const { service, prisma, events } = setup();
    arrange(prisma);
    prisma.workspaceInvitation.updateMany.mockResolvedValue({ count: 0 });
    expect((await failure(service.accept(CTX, INVITATION)))?.code).toBe(
      ErrorCode.INVITATION_INVALID_STATE,
    );
    expect(prisma.workspaceMember.create).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('maps a concurrent duplicate membership (P2002) to 409 ALREADY_MEMBER', async () => {
    const { service, prisma, events } = setup();
    arrange(prisma);
    prisma.workspaceMember.create.mockRejectedValue(uniqueViolation());
    expect((await failure(service.accept(CTX, INVITATION)))?.code).toBe(ErrorCode.ALREADY_MEMBER);
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('gives the ADMIN role of an ADMIN invitation', async () => {
    const { service, prisma } = setup();
    arrange(prisma, invitationRow({ role: 'ADMIN' }));
    prisma.workspaceMember.create.mockResolvedValue({ ...MEMBER_ROW, role: 'ADMIN' });
    await expect(service.accept(CTX, INVITATION)).resolves.toMatchObject({ myRole: 'ADMIN' });
    expect(prisma.workspaceMember.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ role: 'ADMIN' }) }),
    );
  });
});

describe('InvitationsService.decline', () => {
  function arrange(prisma: ReturnType<typeof setup>['prisma'], invitation = invitationRow()) {
    prisma.user.findUnique.mockResolvedValue({ email: 'bob@x.co' });
    prisma.workspaceInvitation.findUnique.mockResolvedValue(invitation);
    prisma.workspaceInvitation.updateMany.mockResolvedValue({ count: 1 });
  }

  it('marks the invitation DECLINED', async () => {
    const { service, prisma, events } = setup();
    arrange(prisma);
    await service.decline(CTX, INVITATION);
    expect(prisma.workspaceInvitation.updateMany).toHaveBeenCalledWith({
      where: { id: INVITATION, status: 'PENDING', expiresAt: { gt: NOW } },
      data: { status: 'DECLINED', respondedAt: NOW },
    });
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 403 INVITATION_EMAIL_MISMATCH for somebody else', async () => {
    const { service, prisma } = setup();
    arrange(prisma);
    prisma.user.findUnique.mockResolvedValue({ email: 'mallory@x.co' });
    expect((await failure(service.decline(CTX, INVITATION)))?.code).toBe(
      ErrorCode.INVITATION_EMAIL_MISMATCH,
    );
    expect(prisma.workspaceInvitation.updateMany).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown id', async () => {
    const { service, prisma } = setup();
    arrange(prisma);
    prisma.workspaceInvitation.findUnique.mockResolvedValue(null);
    expect((await failure(service.decline(CTX, INVITATION)))?.code).toBe(ErrorCode.NOT_FOUND);
  });

  it.each(['ACCEPTED', 'DECLINED', 'REVOKED', 'EXPIRED'])('answers 409 for %s', async (status) => {
    const { service, prisma } = setup();
    arrange(prisma, invitationRow({ status }));
    expect((await failure(service.decline(CTX, INVITATION)))?.code).toBe(
      ErrorCode.INVITATION_INVALID_STATE,
    );
    expect(prisma.workspaceInvitation.updateMany).not.toHaveBeenCalled();
  });

  it('answers 409 when it is already past expiresAt', async () => {
    const { service, prisma } = setup();
    arrange(prisma, invitationRow({ expiresAt: new Date(NOW.getTime() - 1) }));
    expect((await failure(service.decline(CTX, INVITATION)))?.code).toBe(
      ErrorCode.INVITATION_INVALID_STATE,
    );
  });

  it('answers 409 when a concurrent request answered first', async () => {
    const { service, prisma } = setup();
    arrange(prisma);
    prisma.workspaceInvitation.updateMany.mockResolvedValue({ count: 0 });
    expect((await failure(service.decline(CTX, INVITATION)))?.code).toBe(
      ErrorCode.INVITATION_INVALID_STATE,
    );
  });
});
