import { ErrorCode, type Role } from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import type { MutationContext } from '../common/decorators/mutation-context';
import { AppError } from '../common/errors/app-error';
import type { DomainEvents } from '../events/domain-events.service';
import type { PrismaService } from '../prisma/prisma.service';
import { LabelsService } from './labels.service';

const WS = '22222222-2222-4222-8222-222222222222';
const BOARD = '33333333-3333-4333-8333-333333333333';
const LABEL = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ACTOR = '11111111-1111-4111-8111-111111111111';
const CTX: MutationContext = {
  actorId: ACTOR,
  clientMutationId: '77777777-7777-4777-8777-777777777777',
  requestId: 'req-1',
};

function labelRow(overrides: Record<string, unknown> = {}) {
  return { id: LABEL, boardId: BOARD, name: 'Bug', color: 'RED', ...overrides };
}

function setup(role: Role) {
  const order: string[] = [];
  const prisma = {
    label: { create: jest.fn(), findUnique: jest.fn(), update: jest.fn(), delete: jest.fn() },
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
  jest.spyOn(access, 'forBoard').mockResolvedValue({
    userId: ACTOR,
    workspaceId: WS,
    role,
    boardId: BOARD,
    createdById: null,
  });
  jest
    .spyOn(access, 'forLabel')
    .mockResolvedValue({ userId: ACTOR, workspaceId: WS, role, boardId: BOARD, labelId: LABEL });
  const service = new LabelsService(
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

describe('LabelsService.create', () => {
  it.each<Role>(['OWNER', 'ADMIN', 'MEMBER'])(
    'lets %s create a label on the board of the URL and emits label.created',
    async (role) => {
      const { service, prisma, events } = setup(role);
      prisma.label.create.mockResolvedValue(labelRow());
      const label = await service.create(CTX, BOARD, { name: 'Bug', color: 'RED' });

      expect(prisma.label.create.mock.calls[0]![0].data).toEqual({
        boardId: BOARD,
        name: 'Bug',
        color: 'RED',
      });
      expect(label).toEqual({ id: LABEL, boardId: BOARD, name: 'Bug', color: 'RED' });
      expect(events.emit).toHaveBeenCalledWith(
        'label.created',
        expect.objectContaining({
          workspaceId: WS,
          boardId: BOARD,
          actorId: ACTOR,
          clientMutationId: CTX.clientMutationId,
          label,
        }),
      );
    },
  );

  it('answers 404 for non-members without writing', async () => {
    const { service, prisma, access, events } = setup('MEMBER');
    jest.spyOn(access, 'forBoard').mockRejectedValue(AppError.notFound());
    expect((await failure(service.create(CTX, BOARD, { name: '', color: 'RED' })))?.code).toBe(
      ErrorCode.NOT_FOUND,
    );
    expect(prisma.label.create).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });
});

describe('LabelsService.update', () => {
  it('writes only the changed fields and emits label.updated after the commit', async () => {
    const { service, prisma, events, order } = setup('MEMBER');
    prisma.label.findUnique.mockResolvedValue(labelRow());
    prisma.label.update.mockResolvedValue(labelRow({ color: 'BLUE' }));
    const label = await service.update(CTX, LABEL, { name: 'Bug', color: 'BLUE' });

    expect(prisma.label.update.mock.calls[0]![0].data).toEqual({ color: 'BLUE' });
    expect(label.color).toBe('BLUE');
    expect(events.emit).toHaveBeenCalledWith('label.updated', expect.objectContaining({ label }));
    expect(order).toEqual(['tx:start', 'tx:end', 'emit:label.updated']);
  });

  it('does not write or emit when nothing changes', async () => {
    const { service, prisma, events } = setup('MEMBER');
    prisma.label.findUnique.mockResolvedValue(labelRow());
    await service.update(CTX, LABEL, { name: 'Bug' });
    await service.update(CTX, LABEL, {});
    expect(prisma.label.update).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 404 when the label vanished', async () => {
    const { service, prisma } = setup('MEMBER');
    prisma.label.findUnique.mockResolvedValue(null);
    expect((await failure(service.update(CTX, LABEL, { name: 'x' })))?.code).toBe(
      ErrorCode.NOT_FOUND,
    );
  });

  it('answers 404 for non-members', async () => {
    const { service, prisma, access } = setup('MEMBER');
    jest.spyOn(access, 'forLabel').mockRejectedValue(AppError.notFound());
    expect((await failure(service.update(CTX, LABEL, { name: 'x' })))?.code).toBe(
      ErrorCode.NOT_FOUND,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('LabelsService.remove', () => {
  it.each<Role>(['OWNER', 'ADMIN'])('lets %s delete and emits label.deleted', async (role) => {
    const { service, prisma, events, order } = setup(role);
    prisma.label.findUnique.mockResolvedValue(labelRow());
    prisma.label.delete.mockResolvedValue(labelRow());
    await service.remove(CTX, LABEL);
    expect(prisma.label.delete).toHaveBeenCalledWith({ where: { id: LABEL } });
    expect(events.emit).toHaveBeenCalledWith(
      'label.deleted',
      expect.objectContaining({ boardId: BOARD, label: labelRow() }),
    );
    expect(order).toEqual(['tx:start', 'tx:end', 'emit:label.deleted']);
  });

  it('forbids MEMBER (403) without deleting', async () => {
    const { service, prisma, events } = setup('MEMBER');
    expect((await failure(service.remove(CTX, LABEL)))?.code).toBe(ErrorCode.FORBIDDEN);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('answers 404 for non-members', async () => {
    const { service, access, prisma } = setup('OWNER');
    jest.spyOn(access, 'forLabel').mockRejectedValue(AppError.notFound());
    expect((await failure(service.remove(CTX, LABEL)))?.code).toBe(ErrorCode.NOT_FOUND);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
