import { hasText, toCardSummaryDto, toThumbnailUrl, type CardSummaryParts } from './card.mappers';
import type { PrismaService } from '../prisma/prisma.service';
import { findBoardCardSummaries } from './card.queries';

const T0 = new Date('2026-12-01T08:00:00.000Z');

function parts(overrides: Partial<CardSummaryParts> = {}): CardSummaryParts {
  return {
    id: 'c1',
    boardId: 'b1',
    listId: 'l1',
    title: 'Card',
    position: 'a0',
    dueAt: null,
    completedAt: null,
    assigneeIds: [],
    labelIds: [],
    commentCount: 0,
    attachmentCount: 0,
    checklistTotal: 0,
    checklistDone: 0,
    hasDescription: false,
    createdById: null,
    createdAt: T0,
    updatedAt: T0,
    ...overrides,
  };
}

describe('card mappers', () => {
  it('serialises dates as ISO strings and keeps nulls', () => {
    const dto = toCardSummaryDto(parts({ dueAt: new Date('2026-12-20T00:00:00Z') }));
    expect(dto.dueAt).toBe('2026-12-20T00:00:00.000Z');
    expect(dto.completedAt).toBeNull();
    expect(dto.createdAt).toBe(T0.toISOString());
  });

  it('hasText is false for null and for an empty string only', () => {
    expect(hasText(null)).toBe(false);
    expect(hasText('')).toBe(false);
    expect(hasText('x')).toBe(true);
  });

  it('builds a Cloudinary thumbnail only for images served from /upload/', () => {
    const url = 'https://res.cloudinary.com/demo/image/upload/v1/a.png';
    expect(toThumbnailUrl(url, 'image')).toBe(
      'https://res.cloudinary.com/demo/image/upload/c_fill,w_320,h_180/v1/a.png',
    );
    expect(toThumbnailUrl(url, 'raw')).toBeNull();
    expect(toThumbnailUrl('https://example.com/a.png', 'image')).toBeNull();
  });
});

describe('findBoardCardSummaries', () => {
  it('runs one parameterised statement and turns NULL aggregates into empty arrays', async () => {
    const queryRaw = jest.fn().mockResolvedValue([
      { ...parts(), assigneeIds: null, labelIds: ['l1'] },
      { ...parts({ id: 'c2' }), assigneeIds: ['u1'], labelIds: null },
    ]);
    const result = await findBoardCardSummaries(
      { $queryRaw: queryRaw } as unknown as PrismaService,
      'board-1',
    );
    expect(queryRaw).toHaveBeenCalledTimes(1);
    const sql = queryRaw.mock.calls[0]![0] as { sql: string; values: unknown[] };
    expect(sql.values).toEqual(['board-1']);
    expect(sql.sql).toContain('ORDER BY c.position, c.id');
    expect(sql.sql).not.toContain('board-1');
    expect(result.map((c) => [c.assigneeIds, c.labelIds])).toEqual([
      [[], ['l1']],
      [['u1'], []],
    ]);
  });
});
