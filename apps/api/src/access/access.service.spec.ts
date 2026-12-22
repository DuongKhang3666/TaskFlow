import {
  ACTIONS,
  can,
  canWithOwnership,
  ErrorCode,
  OWNERSHIP_ACTIONS,
  ROLES,
} from '@taskflow/shared';
import { AppError } from '../common/errors/app-error';
import type { Prisma } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { AccessService } from './access.service';

const USER = '11111111-1111-4111-8111-111111111111';
const WORKSPACE = '22222222-2222-4222-8222-222222222222';
const BOARD = '33333333-3333-4333-8333-333333333333';
const RESOURCE = '44444444-4444-4444-8444-444444444444';
const OTHER = '55555555-5555-4555-8555-555555555555';

function setup() {
  const prisma = {
    workspaceMember: { findUnique: jest.fn() },
    $queryRaw: jest.fn(),
  };
  const service = new AccessService(prisma as unknown as PrismaService);
  return { prisma, service };
}

async function codeOf(
  promise: Promise<unknown> | (() => unknown),
): Promise<ErrorCode | 'no-error'> {
  try {
    await (typeof promise === 'function' ? promise() : promise);
    return 'no-error';
  } catch (error) {
    if (error instanceof AppError) {
      return error.code;
    }
    throw error;
  }
}

function lastSql(queryRaw: jest.Mock): Prisma.Sql {
  return queryRaw.mock.calls[0]![0] as Prisma.Sql;
}

describe('AccessService.forWorkspace', () => {
  it('returns the role of a member and no board', async () => {
    const { prisma, service } = setup();
    prisma.workspaceMember.findUnique.mockResolvedValue({ role: 'ADMIN' });
    await expect(service.forWorkspace(USER, WORKSPACE)).resolves.toEqual({
      userId: USER,
      workspaceId: WORKSPACE,
      role: 'ADMIN',
      boardId: null,
    });
    expect(prisma.workspaceMember.findUnique).toHaveBeenCalledTimes(1);
    expect(prisma.workspaceMember.findUnique).toHaveBeenCalledWith({
      where: { workspaceId_userId: { workspaceId: WORKSPACE, userId: USER } },
      select: { role: true },
    });
  });

  it('answers 404 NOT_FOUND for a non-member or an unknown workspace', async () => {
    const { prisma, service } = setup();
    prisma.workspaceMember.findUnique.mockResolvedValue(null);
    expect(await codeOf(service.forWorkspace(USER, WORKSPACE))).toBe(ErrorCode.NOT_FOUND);
  });

  it('answers 404 without querying when the id is not a uuid', async () => {
    const { prisma, service } = setup();
    expect(await codeOf(service.forWorkspace(USER, 'not-a-uuid'))).toBe(ErrorCode.NOT_FOUND);
    expect(prisma.workspaceMember.findUnique).not.toHaveBeenCalled();
  });

  it('answers 404 without querying when the user id is not a uuid', async () => {
    const { prisma, service } = setup();
    expect(await codeOf(service.forWorkspace('not-a-uuid', WORKSPACE))).toBe(ErrorCode.NOT_FOUND);
    expect(prisma.workspaceMember.findUnique).not.toHaveBeenCalled();
  });
});

describe.each([
  {
    name: 'forBoard',
    call: (s: AccessService, id: string, user = USER) => s.forBoard(user, id),
    row: { workspaceId: WORKSPACE, boardId: RESOURCE, createdById: OTHER, role: 'MEMBER' },
    expected: { boardId: RESOURCE, createdById: OTHER },
    table: 'FROM boards b',
  },
  {
    name: 'forList',
    call: (s: AccessService, id: string, user = USER) => s.forList(user, id),
    row: { workspaceId: WORKSPACE, boardId: BOARD, role: 'MEMBER' },
    expected: { boardId: BOARD, listId: RESOURCE },
    table: 'FROM lists l',
  },
  {
    name: 'forCard',
    call: (s: AccessService, id: string, user = USER) => s.forCard(user, id),
    row: {
      workspaceId: WORKSPACE,
      boardId: BOARD,
      listId: OTHER,
      createdById: null,
      role: 'MEMBER',
    },
    expected: { boardId: BOARD, cardId: RESOURCE, listId: OTHER, createdById: null },
    table: 'FROM cards c',
  },
  {
    name: 'forChecklistItem',
    call: (s: AccessService, id: string, user = USER) => s.forChecklistItem(user, id),
    row: {
      workspaceId: WORKSPACE,
      boardId: BOARD,
      itemId: RESOURCE,
      cardId: OTHER,
      role: 'MEMBER',
    },
    expected: { boardId: BOARD, itemId: RESOURCE, cardId: OTHER },
    table: 'FROM checklist_items ci',
  },
  {
    name: 'forLabel',
    call: (s: AccessService, id: string, user = USER) => s.forLabel(user, id),
    row: { workspaceId: WORKSPACE, boardId: BOARD, role: 'MEMBER' },
    expected: { boardId: BOARD, labelId: RESOURCE },
    table: 'FROM labels lb',
  },
  {
    name: 'forComment',
    call: (s: AccessService, id: string, user = USER) => s.forComment(user, id),
    row: { workspaceId: WORKSPACE, boardId: BOARD, cardId: OTHER, authorId: USER, role: 'MEMBER' },
    expected: { boardId: BOARD, commentId: RESOURCE, cardId: OTHER, authorId: USER },
    table: 'FROM comments cm',
  },
  {
    name: 'forAttachment',
    call: (s: AccessService, id: string, user = USER) => s.forAttachment(user, id),
    row: {
      workspaceId: WORKSPACE,
      boardId: BOARD,
      cardId: OTHER,
      uploadedById: null,
      role: 'MEMBER',
    },
    expected: { boardId: BOARD, attachmentId: RESOURCE, cardId: OTHER, uploadedById: null },
    table: 'FROM attachments a',
  },
])('AccessService.$name', ({ call, row, expected, table }) => {
  it('resolves workspace, role and resource fields with ONE query joined to workspace_members', async () => {
    const { prisma, service } = setup();
    prisma.$queryRaw.mockResolvedValue([row]);

    await expect(call(service, RESOURCE)).resolves.toEqual({
      userId: USER,
      workspaceId: WORKSPACE,
      role: 'MEMBER',
      ...expected,
    });

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    const sql = lastSql(prisma.$queryRaw);
    expect(sql.sql).toContain(table);
    expect(sql.sql).toContain('JOIN workspace_members wm');
    expect(sql.sql).toContain('wm.user_id =');
    // Parameterised: the acting user and the resource id are bound values, never concatenated.
    expect(sql.values).toEqual([USER, RESOURCE]);
  });

  it('answers 404 without querying when the user id is not a uuid (never a 500 from the cast)', async () => {
    const { prisma, service } = setup();
    expect(await codeOf(call(service, RESOURCE, 'not-a-uuid'))).toBe(ErrorCode.NOT_FOUND);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('answers 404 NOT_FOUND when there is no row (missing resource OR not a member)', async () => {
    const { prisma, service } = setup();
    prisma.$queryRaw.mockResolvedValue([]);
    expect(await codeOf(() => call(service, RESOURCE))).toBe(ErrorCode.NOT_FOUND);
  });

  it.each(['not-a-uuid', '', "x'; DROP TABLE users;--"])(
    'answers 404 without querying when the id is %p',
    async (id) => {
      const { prisma, service } = setup();
      expect(await codeOf(() => call(service, id))).toBe(ErrorCode.NOT_FOUND);
      expect(prisma.$queryRaw).not.toHaveBeenCalled();
    },
  );
});

describe('AccessService - identical 404 for "missing" and "not a member"', () => {
  it('produces equal errors so outsiders cannot probe for existence', async () => {
    const { prisma, service } = setup();
    prisma.$queryRaw.mockResolvedValue([]);
    const missing = await service.forCard(USER, RESOURCE).catch((error: AppError) => error);
    prisma.workspaceMember.findUnique.mockResolvedValue(null);
    const outsider = await service.forWorkspace(USER, WORKSPACE).catch((error: AppError) => error);
    expect(missing).toBeInstanceOf(AppError);
    expect(outsider).toBeInstanceOf(AppError);
    expect((missing as AppError).status).toBe(404);
    expect((outsider as AppError).status).toBe(404);
    expect((missing as AppError).message).toBe((outsider as AppError).message);
  });
});

describe('AccessService - corrupted data', () => {
  it('refuses an unknown role instead of guessing', async () => {
    const { prisma, service } = setup();
    prisma.$queryRaw.mockResolvedValue([
      { workspaceId: WORKSPACE, boardId: BOARD, role: 'SUPERUSER', createdById: null },
    ]);
    await expect(service.forBoard(USER, RESOURCE)).rejects.toThrow('Unexpected workspace role');
  });
});

describe('AccessService.assert', () => {
  const { service } = setup();

  it.each(ROLES.flatMap((role) => ACTIONS.map((action) => ({ role, action }))))(
    '$role / $action follows the permission matrix',
    ({ role, action }) => {
      const run = () => service.assert({ role }, action);
      if (can(role, action)) {
        expect(run).not.toThrow();
      } else {
        expect(run).toThrow(AppError);
        try {
          run();
        } catch (error) {
          expect((error as AppError).code).toBe(ErrorCode.FORBIDDEN);
          expect((error as AppError).status).toBe(403);
        }
      }
    },
  );

  it('does not accept a 🟡 cell without the ownership condition', () => {
    expect(() => service.assert({ role: 'MEMBER' }, 'card:delete')).toThrow(AppError);
    expect(() => service.assert({ role: 'ADMIN' }, 'card:delete')).not.toThrow();
  });
});

describe('AccessService.assertWithOwnership', () => {
  const { service } = setup();

  it.each(
    ROLES.flatMap((role) =>
      OWNERSHIP_ACTIONS.flatMap((action) => [
        { role, action, isOwner: true },
        { role, action, isOwner: false },
      ]),
    ),
  )('$role / $action / owner=$isOwner follows canWithOwnership', ({ role, action, isOwner }) => {
    const run = () => service.assertWithOwnership({ role }, action, isOwner);
    if (canWithOwnership(role, action, isOwner)) {
      expect(run).not.toThrow();
    } else {
      expect(run).toThrow(AppError);
    }
  });

  it('lets a MEMBER delete only their own card, comment and attachment', () => {
    for (const action of ['card:delete', 'comment:delete', 'attachment:delete'] as const) {
      expect(() => service.assertWithOwnership({ role: 'MEMBER' }, action, true)).not.toThrow();
      expect(() => service.assertWithOwnership({ role: 'MEMBER' }, action, false)).toThrow(
        AppError,
      );
    }
  });

  it('lets a MEMBER update only their own board', () => {
    expect(() =>
      service.assertWithOwnership({ role: 'MEMBER' }, 'board:update', true),
    ).not.toThrow();
    expect(() => service.assertWithOwnership({ role: 'MEMBER' }, 'board:update', false)).toThrow(
      AppError,
    );
  });

  it('ownership never upgrades a cell that is a plain "no"', () => {
    expect(() => service.assertWithOwnership({ role: 'MEMBER' }, 'board:delete', true)).toThrow(
      AppError,
    );
    expect(() => service.assertWithOwnership({ role: 'MEMBER' }, 'list:delete', true)).toThrow(
      AppError,
    );
  });

  it('ADMIN and OWNER pass the 🟡 cells regardless of ownership', () => {
    for (const role of ['ADMIN', 'OWNER'] as const) {
      for (const action of OWNERSHIP_ACTIONS) {
        expect(() => service.assertWithOwnership({ role }, action, false)).not.toThrow();
      }
    }
  });
});
