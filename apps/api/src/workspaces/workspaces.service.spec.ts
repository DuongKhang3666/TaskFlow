import { ErrorCode, type Role } from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import type { MutationContext } from '../common/decorators/mutation-context';
import { AppError } from '../common/errors/app-error';
import type { DomainEvents } from '../events/domain-events.service';
import type { PrismaService } from '../prisma/prisma.service';
import { WorkspacesService } from './workspaces.service';

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER_USER = '66666666-6666-4666-8666-666666666666';
const WS = '22222222-2222-4222-8222-222222222222';
const BOARD = '33333333-3333-4333-8333-333333333333';
const CTX: MutationContext = {
  actorId: USER,
  clientMutationId: '77777777-7777-4777-8777-777777777777',
  requestId: 'req-1',
};

const CREATED = new Date('2026-12-01T08:00:00.000Z');
const UPDATED = new Date('2026-12-02T08:00:00.000Z');

function workspaceRow(overrides: Record<string, unknown> = {}) {
  return {
    id: WS,
    name: 'Team',
    description: 'About',
    createdAt: CREATED,
    updatedAt: UPDATED,
    _count: { members: 3 },
    ...overrides,
  };
}

function setup(role: Role = 'OWNER') {
  const order: string[] = [];
  const prisma = {
    workspaceMember: { findMany: jest.fn() },
    workspace: {
      create: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    attachment: { findMany: jest.fn() },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation(async (fn: (tx: typeof prisma) => unknown) => {
    order.push('tx:start');
    const result = await fn(prisma);
    order.push('tx:end');
    return result;
  });
  const events = {
    emit: jest.fn((name: string, _payload?: unknown) => order.push(`emit:${name}`)),
  };
  const access = new AccessService(prisma as unknown as PrismaService);
  const forWorkspace = jest
    .spyOn(access, 'forWorkspace')
    .mockResolvedValue({ userId: USER, workspaceId: WS, role, boardId: null });
  const service = new WorkspacesService(
    prisma as unknown as PrismaService,
    access,
    events as unknown as DomainEvents,
  );
  return { service, prisma, events, order, forWorkspace };
}

async function codeOf(promise: Promise<unknown>): Promise<ErrorCode | 'no-error'> {
  try {
    await promise;
    return 'no-error';
  } catch (error) {
    if (error instanceof AppError) {
      return error.code;
    }
    throw error;
  }
}

describe('WorkspacesService.list', () => {
  it('returns my workspaces with role and member count, newest first', async () => {
    const { service, prisma } = setup();
    prisma.workspaceMember.findMany.mockResolvedValue([
      { role: 'ADMIN', workspace: workspaceRow() },
      {
        role: 'MEMBER',
        workspace: workspaceRow({ id: OTHER_USER, name: 'Older', _count: { members: 1 } }),
      },
    ]);
    const result = await service.list(USER);
    expect(result).toEqual([
      {
        id: WS,
        name: 'Team',
        description: 'About',
        myRole: 'ADMIN',
        memberCount: 3,
        createdAt: '2026-12-01T08:00:00.000Z',
        updatedAt: '2026-12-02T08:00:00.000Z',
      },
      expect.objectContaining({ name: 'Older', myRole: 'MEMBER', memberCount: 1 }),
    ]);
    expect(prisma.workspaceMember.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: USER },
        orderBy: [{ workspace: { createdAt: 'desc' } }, { workspaceId: 'desc' }],
      }),
    );
  });
});

describe('WorkspacesService.create', () => {
  it('creates the workspace and its OWNER membership in one statement', async () => {
    const { service, prisma } = setup();
    prisma.workspace.create.mockResolvedValue(workspaceRow({ _count: { members: 1 } }));
    const dto = await service.create(CTX, { name: 'Team', description: undefined });
    expect(prisma.workspace.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          name: 'Team',
          description: null,
          members: { create: { userId: USER, role: 'OWNER' } },
        },
      }),
    );
    expect(dto).toMatchObject({ myRole: 'OWNER', memberCount: 1 });
  });
});

describe('WorkspacesService.get', () => {
  it('returns the workspace with the caller role', async () => {
    const { service, prisma } = setup('MEMBER');
    prisma.workspace.findUnique.mockResolvedValue(workspaceRow());
    await expect(service.get(USER, WS)).resolves.toMatchObject({ id: WS, myRole: 'MEMBER' });
  });

  it('propagates 404 for non-members and does not touch the workspace table', async () => {
    const { service, prisma, forWorkspace } = setup();
    forWorkspace.mockRejectedValue(AppError.notFound());
    expect(await codeOf(service.get(USER, WS))).toBe(ErrorCode.NOT_FOUND);
    expect(prisma.workspace.findUnique).not.toHaveBeenCalled();
  });
});

describe('WorkspacesService.update', () => {
  it('forbids MEMBER (403) before touching the database', async () => {
    const { service, prisma, events } = setup('MEMBER');
    expect(await codeOf(service.update(CTX, WS, { name: 'New' }))).toBe(ErrorCode.FORBIDDEN);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it.each<Role>(['OWNER', 'ADMIN'])(
    'lets %s rename and emits workspace.updated with changes',
    async (role) => {
      const { service, prisma, events, order } = setup(role);
      prisma.workspace.findUnique.mockResolvedValue(workspaceRow());
      prisma.workspace.update.mockResolvedValue(workspaceRow({ name: 'New', description: null }));

      const dto = await service.update(CTX, WS, { name: 'New', description: null });

      expect(dto).toMatchObject({ name: 'New', description: null, myRole: role });
      expect(prisma.workspace.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { name: 'New', description: null } }),
      );
      expect(events.emit).toHaveBeenCalledTimes(1);
      expect(events.emit).toHaveBeenCalledWith(
        'workspace.updated',
        expect.objectContaining({
          actorId: USER,
          clientMutationId: CTX.clientMutationId,
          workspaceId: WS,
          boardId: null,
          workspace: expect.objectContaining({ id: WS, name: 'New', description: null }),
          changes: [
            { field: 'name', from: 'Team', to: 'New' },
            { field: 'description', from: 'About', to: null },
          ],
        }),
      );
      // Emitted only after the transaction resolved (never inside the callback).
      expect(order).toEqual(['tx:start', 'tx:end', 'emit:workspace.updated']);
    },
  );

  it('only reports the fields that really changed', async () => {
    const { service, prisma, events } = setup();
    prisma.workspace.findUnique.mockResolvedValue(workspaceRow());
    prisma.workspace.update.mockResolvedValue(workspaceRow({ description: 'Other' }));
    await service.update(CTX, WS, { name: 'Team', description: 'Other' });
    expect(events.emit).toHaveBeenCalledWith(
      'workspace.updated',
      expect.objectContaining({
        changes: [{ field: 'description', from: 'About', to: 'Other' }],
      }),
    );
    expect(prisma.workspace.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { name: 'Team', description: 'Other' } }),
    );
  });

  it('is a silent no-op when nothing changes (no write, no event)', async () => {
    const { service, prisma, events } = setup();
    prisma.workspace.findUnique.mockResolvedValue(workspaceRow());
    await expect(service.update(CTX, WS, { name: 'Team' })).resolves.toMatchObject({
      name: 'Team',
    });
    await service.update(CTX, WS, {});
    expect(prisma.workspace.update).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 404 when the workspace vanished meanwhile and emits nothing', async () => {
    const { service, prisma, events } = setup();
    prisma.workspace.findUnique.mockResolvedValue(null);
    expect(await codeOf(service.update(CTX, WS, { name: 'New' }))).toBe(ErrorCode.NOT_FOUND);
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('does not emit when the transaction fails', async () => {
    const { service, prisma, events } = setup();
    prisma.workspace.findUnique.mockResolvedValue(workspaceRow());
    prisma.workspace.update.mockRejectedValue(new Error('db down'));
    await expect(service.update(CTX, WS, { name: 'New' })).rejects.toThrow('db down');
    expect(events.emit).not.toHaveBeenCalled();
  });
});

describe('WorkspacesService.remove', () => {
  it.each<Role>(['ADMIN', 'MEMBER'])('forbids %s (403)', async (role) => {
    const { service, prisma, events } = setup(role);
    expect(await codeOf(service.remove(CTX, WS))).toBe(ErrorCode.FORBIDDEN);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('collects members, boards and attachments BEFORE the delete and puts them in the event', async () => {
    const { service, prisma, events, order } = setup('OWNER');
    const calls: string[] = [];
    prisma.workspace.findUnique.mockImplementation(async () => {
      calls.push('collect-workspace');
      return {
        id: WS,
        name: 'Team',
        members: [{ userId: USER }, { userId: OTHER_USER }],
        boards: [{ id: BOARD }],
      };
    });
    prisma.attachment.findMany.mockImplementation(async () => {
      calls.push('collect-attachments');
      return [
        { publicId: 'tf/a', resourceType: 'image' },
        { publicId: 'tf/b', resourceType: 'raw' },
        { publicId: 'tf/c', resourceType: 'weird' },
      ];
    });
    prisma.workspace.delete.mockImplementation(async () => {
      calls.push('delete');
    });

    await service.remove(CTX, WS);

    expect(calls).toEqual(['collect-workspace', 'collect-attachments', 'delete']);
    expect(prisma.attachment.findMany).toHaveBeenCalledWith({
      where: { card: { board: { workspaceId: WS } } },
      select: { publicId: true, resourceType: true },
    });
    expect(events.emit).toHaveBeenCalledWith(
      'workspace.deleted',
      expect.objectContaining({
        workspaceId: WS,
        boardId: null,
        actorId: USER,
        workspace: { id: WS, name: 'Team' },
        memberUserIds: [USER, OTHER_USER],
        boardIds: [BOARD],
        attachments: [
          { publicId: 'tf/a', resourceType: 'image' },
          { publicId: 'tf/b', resourceType: 'raw' },
          { publicId: 'tf/c', resourceType: 'raw' },
        ],
      }),
    );
    expect(order).toEqual(['tx:start', 'tx:end', 'emit:workspace.deleted']);
  });

  it('does not emit workspace.deleted when the delete fails', async () => {
    const { service, prisma, events } = setup('OWNER');
    prisma.workspace.findUnique.mockResolvedValue({
      id: WS,
      name: 'Team',
      members: [],
      boards: [],
    });
    prisma.attachment.findMany.mockResolvedValue([]);
    prisma.workspace.delete.mockRejectedValue(new Error('boom'));
    await expect(service.remove(CTX, WS)).rejects.toThrow('boom');
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 404 when the workspace is already gone', async () => {
    const { service, prisma, events } = setup('OWNER');
    prisma.workspace.findUnique.mockResolvedValue(null);
    expect(await codeOf(service.remove(CTX, WS))).toBe(ErrorCode.NOT_FOUND);
    expect(prisma.workspace.delete).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });
});
