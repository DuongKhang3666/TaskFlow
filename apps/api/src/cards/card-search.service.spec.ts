import { ErrorCode, PAGINATION, type Role, type SearchCardsQuery } from '@taskflow/shared';
import { AccessService } from '../access/access.service';
import { AppError } from '../common/errors/app-error';
import { encodeCursor } from '../common/pagination/cursor';
import type { PrismaService } from '../prisma/prisma.service';
import { CardSearchService } from './card-search.service';

const WS = '22222222-2222-4222-8222-222222222222';
const BOARD = '33333333-3333-4333-8333-333333333333';
const LIST = '44444444-4444-4444-8444-444444444444';
const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '55555555-5555-4555-8555-555555555555';

function row(n: number, overrides: Record<string, unknown> = {}) {
  const id = `cccccccc-cccc-4ccc-8ccc-${String(n).padStart(12, '0')}`;
  return {
    id,
    boardId: BOARD,
    listId: LIST,
    title: `Card ${n}`,
    position: 'a0',
    dueAt: null,
    completedAt: null,
    createdById: ME,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    updatedAt: new Date(Date.UTC(2026, 11, 20 - n)),
    hasDescription: false,
    assigneeIds: null,
    labelIds: ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'],
    commentCount: 0,
    attachmentCount: 0,
    checklistTotal: 0,
    checklistDone: 0,
    boardTitle: 'Sprint',
    listTitle: 'Todo',
    ...overrides,
  };
}

function query(overrides: Partial<SearchCardsQuery> = {}): SearchCardsQuery {
  return { limit: PAGINATION.defaultLimit, ...overrides };
}

function setup(role: Role | 'none' = 'MEMBER') {
  const prisma = { $queryRaw: jest.fn().mockResolvedValue([]) };
  const access = new AccessService(prisma as unknown as PrismaService);
  const forWorkspace = jest.spyOn(access, 'forWorkspace');
  if (role === 'none') {
    forWorkspace.mockRejectedValue(AppError.notFound());
  } else {
    forWorkspace.mockResolvedValue({ userId: ME, workspaceId: WS, role, boardId: null });
  }
  const service = new CardSearchService(prisma as unknown as PrismaService, access);
  return { service, prisma, forWorkspace };
}

function sqlOf(prisma: { $queryRaw: jest.Mock }) {
  return prisma.$queryRaw.mock.calls[0]![0] as { sql: string; values: unknown[] };
}

describe('CardSearchService.search', () => {
  it('answers 404 to a non-member before querying anything', async () => {
    const { service, prisma } = setup('none');
    await expect(service.search(ME, WS, query())).rejects.toMatchObject({
      code: ErrorCode.NOT_FOUND,
    });
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it.each<Role>(['OWNER', 'ADMIN', 'MEMBER'])('lets a %s search', async (role) => {
    const { service } = setup(role);
    await expect(service.search(ME, WS, query({ q: 'ab' }))).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
  });

  it('resolves assigneeId=me to the caller and scopes by the workspace of the membership', async () => {
    const { service, prisma } = setup();
    await service.search(ME, WS, query({ assigneeId: 'me' }));
    expect(sqlOf(prisma).values).toEqual([WS, ME, PAGINATION.defaultLimit + 1]);
  });

  it('passes an explicit assignee id through', async () => {
    const { service, prisma } = setup();
    await service.search(ME, WS, query({ assigneeId: OTHER }));
    expect(sqlOf(prisma).values).toContain(OTHER);
  });

  it('maps rows to results with board/list names and a cursor on (updatedAt, id)', async () => {
    const { service, prisma } = setup();
    const rows = [row(1), row(2), row(3)];
    prisma.$queryRaw.mockResolvedValue(rows);
    const page = await service.search(ME, WS, query({ limit: 2 }));

    expect(page.items).toHaveLength(2);
    expect(page.items[0]).toMatchObject({
      card: { id: rows[0]!.id, assigneeIds: [], title: 'Card 1', hasDescription: false },
      board: { id: BOARD, title: 'Sprint' },
      list: { id: LIST, title: 'Todo' },
    });
    expect(page.items[0]!.card).not.toHaveProperty('boardTitle');
    expect(page.nextCursor).toBe(encodeCursor(rows[1]!.updatedAt, rows[1]!.id));
    expect(sqlOf(prisma).values.at(-1)).toBe(3);
  });

  it('has no next cursor on the last page', async () => {
    const { service, prisma } = setup();
    prisma.$queryRaw.mockResolvedValue([row(1)]);
    expect((await service.search(ME, WS, query({ limit: 2 }))).nextCursor).toBeNull();
  });

  it('applies a decoded cursor and rejects a malformed one with 400', async () => {
    const { service, prisma } = setup();
    const last = row(2);
    await service.search(ME, WS, query({ cursor: encodeCursor(last.updatedAt, last.id) }));
    expect(sqlOf(prisma).sql).toContain('(c.updated_at, c.id) <');
    await expect(service.search(ME, WS, query({ cursor: 'garbage' }))).rejects.toMatchObject({
      code: ErrorCode.VALIDATION_ERROR,
    });
  });
});
