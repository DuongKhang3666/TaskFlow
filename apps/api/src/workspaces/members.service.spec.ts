import { ErrorCode, type Role } from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import type { MutationContext } from '../common/decorators/mutation-context';
import { AppError } from '../common/errors/app-error';
import type { DomainEvents } from '../events/domain-events.service';
import type { PrismaService } from '../prisma/prisma.service';
import { MembersService } from './members.service';

const WS = '22222222-2222-4222-8222-222222222222';
const ACTOR = '11111111-1111-4111-8111-111111111111';
const TARGET = '33333333-3333-4333-8333-333333333333';
const BOARD_A = '44444444-4444-4444-8444-444444444444';
const BOARD_B = '55555555-5555-4555-8555-555555555555';
const CTX: MutationContext = {
  actorId: ACTOR,
  clientMutationId: '77777777-7777-4777-8777-777777777777',
  requestId: 'req-1',
};
const JOINED = new Date('2026-12-01T08:00:00.000Z');

function memberRow(userId: string, name: string, role: Role) {
  return {
    role,
    joinedAt: JOINED,
    user: { id: userId, name, avatarUrl: null, email: `${name.toLowerCase()}@x.co` },
  };
}

function setup(actorRole: Role) {
  const order: string[] = [];
  const prisma = {
    workspaceMember: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    cardAssignee: { deleteMany: jest.fn() },
    board: { findMany: jest.fn() },
    $transaction: jest.fn(),
  };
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
  const service = new MembersService(
    prisma as unknown as PrismaService,
    access,
    events as unknown as DomainEvents,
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

describe('MembersService.list', () => {
  it.each<Role>(['OWNER', 'ADMIN', 'MEMBER'])(
    'lets %s list members: OWNER, ADMIN, MEMBER, then by name',
    async (role) => {
      const { service, prisma } = setup(role);
      prisma.workspaceMember.findMany.mockResolvedValue([
        memberRow('u-4', 'Zoe', 'MEMBER'),
        memberRow('u-3', 'adam', 'MEMBER'),
        memberRow('u-2', 'Bob', 'ADMIN'),
        memberRow('u-1', 'Olive', 'OWNER'),
      ]);
      const list = await service.list(ACTOR, WS);
      expect(list.map((m) => `${m.role}:${m.user.name}`)).toEqual([
        'OWNER:Olive',
        'ADMIN:Bob',
        'MEMBER:adam',
        'MEMBER:Zoe',
      ]);
      expect(list[0]).toEqual({
        user: { id: 'u-1', name: 'Olive', avatarUrl: null, email: 'olive@x.co' },
        role: 'OWNER',
        joinedAt: '2026-12-01T08:00:00.000Z',
      });
    },
  );

  it('propagates 404 for non-members', async () => {
    const { service, access, prisma } = setup('MEMBER');
    jest.spyOn(access, 'forWorkspace').mockRejectedValue(AppError.notFound());
    expect((await failure(service.list(ACTOR, WS)))?.code).toBe(ErrorCode.NOT_FOUND);
    expect(prisma.workspaceMember.findMany).not.toHaveBeenCalled();
  });
});

describe('MembersService.changeRole', () => {
  it('lets the OWNER promote a MEMBER and emits workspace.member_role_changed after commit', async () => {
    const { service, prisma, events, order } = setup('OWNER');
    prisma.workspaceMember.findUnique.mockResolvedValue(memberRow(TARGET, 'Tom', 'MEMBER'));
    prisma.workspaceMember.update.mockResolvedValue(memberRow(TARGET, 'Tom', 'ADMIN'));

    const dto = await service.changeRole(CTX, WS, TARGET, { role: 'ADMIN' });

    expect(dto).toMatchObject({ role: 'ADMIN', user: { id: TARGET } });
    expect(prisma.workspaceMember.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          workspaceId_userId: { workspaceId: WS, userId: TARGET },
          role: { not: 'OWNER' },
        },
        data: { role: 'ADMIN' },
      }),
    );
    expect(events.emit).toHaveBeenCalledWith(
      'workspace.member_role_changed',
      expect.objectContaining({
        workspaceId: WS,
        boardId: null,
        actorId: ACTOR,
        previousRole: 'MEMBER',
        member: expect.objectContaining({ role: 'ADMIN' }),
      }),
    );
    expect(order).toEqual(['tx:start', 'tx:end', 'emit:workspace.member_role_changed']);
  });

  it('lets the OWNER demote an ADMIN', async () => {
    const { service, prisma, events } = setup('OWNER');
    prisma.workspaceMember.findUnique.mockResolvedValue(memberRow(TARGET, 'Tom', 'ADMIN'));
    prisma.workspaceMember.update.mockResolvedValue(memberRow(TARGET, 'Tom', 'MEMBER'));
    await service.changeRole(CTX, WS, TARGET, { role: 'MEMBER' });
    expect(events.emit).toHaveBeenCalledWith(
      'workspace.member_role_changed',
      expect.objectContaining({ previousRole: 'ADMIN' }),
    );
  });

  it.each<Role>(['ADMIN', 'MEMBER'])(
    'forbids %s from changing roles (403 FORBIDDEN)',
    async (role) => {
      const { service, prisma, events } = setup(role);
      prisma.workspaceMember.findUnique.mockResolvedValue(memberRow(TARGET, 'Tom', 'MEMBER'));
      const error = await failure(service.changeRole(CTX, WS, TARGET, { role: 'ADMIN' }));
      expect(error?.code).toBe(ErrorCode.FORBIDDEN);
      expect(prisma.workspaceMember.update).not.toHaveBeenCalled();
      expect(events.emit).not.toHaveBeenCalled();
    },
  );

  it.each<Role>(['OWNER', 'ADMIN', 'MEMBER'])(
    'answers 403 CANNOT_MODIFY_OWNER when %s targets the owner',
    async (role) => {
      const { service, prisma, events } = setup(role);
      prisma.workspaceMember.findUnique.mockResolvedValue(memberRow(TARGET, 'Olive', 'OWNER'));
      const error = await failure(service.changeRole(CTX, WS, TARGET, { role: 'MEMBER' }));
      expect(error?.code).toBe(ErrorCode.CANNOT_MODIFY_OWNER);
      expect(error?.status).toBe(403);
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(events.emit).not.toHaveBeenCalled();
    },
  );

  it('answers 404 when the target is not a member', async () => {
    const { service, prisma } = setup('OWNER');
    prisma.workspaceMember.findUnique.mockResolvedValue(null);
    expect((await failure(service.changeRole(CTX, WS, TARGET, { role: 'ADMIN' })))?.code).toBe(
      ErrorCode.NOT_FOUND,
    );
  });

  it('is idempotent: same role means no update and no event', async () => {
    const { service, prisma, events } = setup('OWNER');
    prisma.workspaceMember.findUnique.mockResolvedValue(memberRow(TARGET, 'Tom', 'ADMIN'));
    await expect(service.changeRole(CTX, WS, TARGET, { role: 'ADMIN' })).resolves.toMatchObject({
      role: 'ADMIN',
    });
    expect(prisma.workspaceMember.update).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('re-checks inside the transaction: the target became OWNER meanwhile', async () => {
    const { service, prisma, events } = setup('OWNER');
    prisma.workspaceMember.findUnique
      .mockResolvedValueOnce(memberRow(TARGET, 'Tom', 'ADMIN'))
      .mockResolvedValueOnce(memberRow(TARGET, 'Tom', 'OWNER'));
    const error = await failure(service.changeRole(CTX, WS, TARGET, { role: 'MEMBER' }));
    expect(error?.code).toBe(ErrorCode.CANNOT_MODIFY_OWNER);
    expect(prisma.workspaceMember.update).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });
});

describe('MembersService.remove', () => {
  function expectRemoval(prisma: ReturnType<typeof setup>['prisma'], userId: string, role: Role) {
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    // The delete is filtered on the role the permission check used (race-safe).
    expect(prisma.workspaceMember.deleteMany).toHaveBeenCalledWith({
      where: { workspaceId: WS, userId, role },
    });
    expect(prisma.cardAssignee.deleteMany).toHaveBeenCalledWith({
      where: { userId, card: { board: { workspaceId: WS } } },
    });
  }

  function arrange(prisma: ReturnType<typeof setup>['prisma'], targetRole: Role | null) {
    prisma.workspaceMember.findUnique.mockResolvedValue(
      targetRole ? memberRow(TARGET, 'Tom', targetRole) : null,
    );
    prisma.workspaceMember.deleteMany.mockResolvedValue({ count: 1 });
    prisma.cardAssignee.deleteMany.mockResolvedValue({ count: 2 });
    prisma.board.findMany.mockResolvedValue([{ id: BOARD_A }, { id: BOARD_B }]);
  }

  it('lets the OWNER remove an ADMIN; assignments go in the same transaction; event has board ids', async () => {
    const { service, prisma, events, order } = setup('OWNER');
    arrange(prisma, 'ADMIN');
    await service.remove(CTX, WS, TARGET);
    expectRemoval(prisma, TARGET, 'ADMIN');
    expect(events.emit).toHaveBeenCalledWith(
      'workspace.member_removed',
      expect.objectContaining({
        workspaceId: WS,
        boardId: null,
        actorId: ACTOR,
        userId: TARGET,
        reason: 'REMOVED',
        boardIds: [BOARD_A, BOARD_B],
      }),
    );
    expect(order).toEqual(['tx:start', 'tx:end', 'emit:workspace.member_removed']);
  });

  it('lets an ADMIN remove a MEMBER', async () => {
    const { service, prisma, events } = setup('ADMIN');
    arrange(prisma, 'MEMBER');
    await service.remove(CTX, WS, TARGET);
    expectRemoval(prisma, TARGET, 'MEMBER');
    expect(events.emit).toHaveBeenCalledTimes(1);
  });

  it('forbids an ADMIN from removing another ADMIN (403)', async () => {
    const { service, prisma, events } = setup('ADMIN');
    arrange(prisma, 'ADMIN');
    expect((await failure(service.remove(CTX, WS, TARGET)))?.code).toBe(ErrorCode.FORBIDDEN);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it.each<Role>(['ADMIN', 'MEMBER'])(
    'forbids a MEMBER from removing a %s (403)',
    async (targetRole) => {
      const { service, prisma } = setup('MEMBER');
      arrange(prisma, targetRole);
      expect((await failure(service.remove(CTX, WS, TARGET)))?.code).toBe(ErrorCode.FORBIDDEN);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    },
  );

  it.each<Role>(['OWNER', 'ADMIN', 'MEMBER'])(
    'answers 403 CANNOT_MODIFY_OWNER when %s removes the owner',
    async (role) => {
      const { service, prisma, events } = setup(role);
      arrange(prisma, 'OWNER');
      const error = await failure(service.remove(CTX, WS, TARGET));
      expect(error?.code).toBe(ErrorCode.CANNOT_MODIFY_OWNER);
      expect(error?.status).toBe(403);
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(events.emit).not.toHaveBeenCalled();
    },
  );

  it('answers 404 when the target is not a member', async () => {
    const { service, prisma } = setup('OWNER');
    arrange(prisma, null);
    expect((await failure(service.remove(CTX, WS, TARGET)))?.code).toBe(ErrorCode.NOT_FOUND);
  });

  it.each<Role>(['ADMIN', 'MEMBER'])('lets a %s leave (reason LEFT)', async (role) => {
    const { service, prisma, events } = setup(role);
    arrange(prisma, null);
    await service.remove(CTX, WS, ACTOR);
    expectRemoval(prisma, ACTOR, role);
    expect(prisma.workspaceMember.findUnique).not.toHaveBeenCalled();
    expect(events.emit).toHaveBeenCalledWith(
      'workspace.member_removed',
      expect.objectContaining({ userId: ACTOR, reason: 'LEFT', boardIds: [BOARD_A, BOARD_B] }),
    );
  });

  it('answers 409 OWNER_CANNOT_LEAVE when the OWNER leaves', async () => {
    const { service, prisma, events } = setup('OWNER');
    const error = await failure(service.remove(CTX, WS, ACTOR));
    expect(error?.code).toBe(ErrorCode.OWNER_CANNOT_LEAVE);
    expect(error?.status).toBe(409);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 404 and emits nothing when a concurrent request already removed the member', async () => {
    const { service, prisma, events } = setup('OWNER');
    arrange(prisma, 'MEMBER');
    prisma.workspaceMember.deleteMany.mockResolvedValue({ count: 0 });
    prisma.workspaceMember.findUnique.mockResolvedValueOnce(memberRow(TARGET, 'Tom', 'MEMBER'));
    prisma.workspaceMember.findUnique.mockResolvedValueOnce(null);
    expect((await failure(service.remove(CTX, WS, TARGET)))?.code).toBe(ErrorCode.NOT_FOUND);
    expect(prisma.cardAssignee.deleteMany).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers CANNOT_MODIFY_OWNER when the target was promoted to OWNER after the checks', async () => {
    const { service, prisma, events } = setup('ADMIN');
    arrange(prisma, 'MEMBER');
    prisma.workspaceMember.deleteMany.mockResolvedValue({ count: 0 });
    prisma.workspaceMember.findUnique.mockResolvedValueOnce(memberRow(TARGET, 'Tom', 'MEMBER'));
    prisma.workspaceMember.findUnique.mockResolvedValueOnce({ role: 'OWNER' });
    expect((await failure(service.remove(CTX, WS, TARGET)))?.code).toBe(
      ErrorCode.CANNOT_MODIFY_OWNER,
    );
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('re-checks permission against the CURRENT role when the target was promoted meanwhile (403 for an ADMIN)', async () => {
    const { service, prisma, events } = setup('ADMIN');
    arrange(prisma, 'MEMBER');
    prisma.workspaceMember.deleteMany.mockResolvedValue({ count: 0 });
    prisma.workspaceMember.findUnique.mockResolvedValueOnce(memberRow(TARGET, 'Tom', 'MEMBER'));
    prisma.workspaceMember.findUnique.mockResolvedValueOnce({ role: 'ADMIN' });
    expect((await failure(service.remove(CTX, WS, TARGET)))?.code).toBe(ErrorCode.FORBIDDEN);
    expect(prisma.workspaceMember.deleteMany).toHaveBeenCalledTimes(1);
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('retries once with the current role when it changed but the actor may still remove it', async () => {
    const { service, prisma, events } = setup('OWNER');
    arrange(prisma, 'MEMBER');
    prisma.workspaceMember.deleteMany
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValueOnce({ count: 1 });
    prisma.workspaceMember.findUnique.mockResolvedValueOnce(memberRow(TARGET, 'Tom', 'MEMBER'));
    prisma.workspaceMember.findUnique.mockResolvedValueOnce({ role: 'ADMIN' });
    await service.remove(CTX, WS, TARGET);
    expect(prisma.workspaceMember.deleteMany).toHaveBeenLastCalledWith({
      where: { workspaceId: WS, userId: TARGET, role: 'ADMIN' },
    });
    expect(events.emit).toHaveBeenCalledTimes(1);
  });

  it('does not emit when removing the assignments fails (whole transaction rolls back)', async () => {
    const { service, prisma, events } = setup('OWNER');
    arrange(prisma, 'MEMBER');
    prisma.cardAssignee.deleteMany.mockRejectedValue(new Error('db down'));
    await expect(service.remove(CTX, WS, TARGET)).rejects.toThrow('db down');
    expect(events.emit).not.toHaveBeenCalled();
  });
});

describe('MembersService.transferOwnership', () => {
  function arrange(prisma: ReturnType<typeof setup>['prisma']) {
    prisma.workspaceMember.findUnique.mockResolvedValue({ role: 'MEMBER' });
    prisma.workspaceMember.updateMany.mockResolvedValue({ count: 1 });
    prisma.workspaceMember.findMany.mockResolvedValue([
      memberRow(ACTOR, 'Olive', 'ADMIN'),
      memberRow(TARGET, 'Tom', 'OWNER'),
    ]);
  }

  it('demotes the old owner to ADMIN FIRST, then promotes the target, in one transaction', async () => {
    const { service, prisma, events, order } = setup('OWNER');
    arrange(prisma);
    const calls: string[] = [];
    prisma.workspaceMember.updateMany.mockImplementation(async (args: { data: { role: Role } }) => {
      calls.push(args.data.role === 'ADMIN' ? 'demote' : 'promote');
      return { count: 1 };
    });

    const members = await service.transferOwnership(CTX, WS, { userId: TARGET });

    expect(calls).toEqual(['demote', 'promote']);
    expect(prisma.workspaceMember.updateMany).toHaveBeenCalledWith({
      where: { workspaceId: WS, userId: ACTOR, role: 'OWNER' },
      data: { role: 'ADMIN' },
    });
    expect(prisma.workspaceMember.updateMany).toHaveBeenCalledWith({
      where: { workspaceId: WS, userId: TARGET },
      data: { role: 'OWNER' },
    });
    expect(members.map((m) => m.role)).toEqual(['OWNER', 'ADMIN']);
    expect(events.emit).toHaveBeenCalledWith(
      'workspace.ownership_transferred',
      expect.objectContaining({
        workspaceId: WS,
        boardId: null,
        previousOwnerId: ACTOR,
        newOwnerId: TARGET,
        members,
      }),
    );
    expect(order).toEqual(['tx:start', 'tx:end', 'emit:workspace.ownership_transferred']);
  });

  it.each<Role>(['ADMIN', 'MEMBER'])('forbids %s (403)', async (role) => {
    const { service, prisma, events } = setup(role);
    arrange(prisma);
    expect((await failure(service.transferOwnership(CTX, WS, { userId: TARGET })))?.code).toBe(
      ErrorCode.FORBIDDEN,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 422 TARGET_NOT_MEMBER and changes nothing when the target is not a member', async () => {
    const { service, prisma, events } = setup('OWNER');
    arrange(prisma);
    prisma.workspaceMember.findUnique.mockResolvedValue(null);
    const error = await failure(service.transferOwnership(CTX, WS, { userId: TARGET }));
    expect(error?.code).toBe(ErrorCode.TARGET_NOT_MEMBER);
    expect(error?.status).toBe(422);
    expect(prisma.workspaceMember.updateMany).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 422 TARGET_NOT_MEMBER and rolls back the demotion when the target left meanwhile', async () => {
    const { service, prisma, events } = setup('OWNER');
    arrange(prisma);
    prisma.workspaceMember.updateMany
      .mockResolvedValueOnce({ count: 1 }) // demotion
      .mockResolvedValueOnce({ count: 0 }); // promotion: the target row is gone
    const error = await failure(service.transferOwnership(CTX, WS, { userId: TARGET }));
    expect(error?.code).toBe(ErrorCode.TARGET_NOT_MEMBER);
    expect(error?.status).toBe(422);
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('rejects transferring to yourself with 400 VALIDATION_ERROR', async () => {
    const { service, prisma } = setup('OWNER');
    const error = await failure(service.transferOwnership(CTX, WS, { userId: ACTOR }));
    expect(error?.code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(error?.details).toEqual([
      { path: 'userId', message: 'Ownership cannot be transferred to yourself' },
    ]);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('answers 403 and never promotes when the actor lost ownership concurrently', async () => {
    const { service, prisma, events } = setup('OWNER');
    arrange(prisma);
    prisma.workspaceMember.updateMany.mockResolvedValue({ count: 0 });
    expect((await failure(service.transferOwnership(CTX, WS, { userId: TARGET })))?.code).toBe(
      ErrorCode.FORBIDDEN,
    );
    expect(prisma.workspaceMember.updateMany).toHaveBeenCalledTimes(1); // never reaches the promotion
    expect(events.emit).not.toHaveBeenCalled();
  });
});
