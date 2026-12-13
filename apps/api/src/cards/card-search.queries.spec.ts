import { Prisma } from '../generated/prisma/client';
import {
  buildSearchConditions,
  type CardSearchCriteria,
  escapeLike,
  findCardSearchRows,
} from './card-search.queries';

const WS = '22222222-2222-4222-8222-222222222222';
const BOARD = '33333333-3333-4333-8333-333333333333';
const USER = '11111111-1111-4111-8111-111111111111';
const LABEL = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const NOW = new Date('2026-12-10T10:00:00.000Z');

function criteria(overrides: Partial<CardSearchCriteria> = {}): CardSearchCriteria {
  return { workspaceId: WS, cursor: null, take: 21, now: NOW, ...overrides };
}

function render(conditions: Prisma.Sql[]) {
  const joined = Prisma.join(conditions, ' AND ');
  return { sql: joined.text, values: joined.values };
}

describe('escapeLike', () => {
  it('escapes LIKE wildcards and the escape character', () => {
    expect(escapeLike('100%_done\\')).toBe('100\\%\\_done\\\\');
    expect(escapeLike('plain')).toBe('plain');
  });
});

describe('buildSearchConditions', () => {
  it('always scopes to the workspace and nothing else by default', () => {
    const { sql, values } = render(buildSearchConditions(criteria()));
    expect(sql).toBe('b.workspace_id = $1::uuid');
    expect(values).toEqual([WS]);
  });

  it('matches title or description case-insensitively with an escaped, bound pattern', () => {
    const { sql, values } = render(buildSearchConditions(criteria({ q: '50%_off' })));
    expect(sql).toContain("c.title ILIKE $2 ESCAPE '\\' OR c.description ILIKE $3 ESCAPE '\\'");
    expect(values).toEqual([WS, '%50\\%\\_off%', '%50\\%\\_off%']);
  });

  it('never inlines user input into the SQL text', () => {
    const hostile = "'; DROP TABLE cards; --";
    const { sql, values } = render(
      buildSearchConditions(criteria({ q: hostile, boardId: BOARD, labelId: LABEL })),
    );
    expect(sql).not.toContain('DROP');
    expect(values).toContain(`%${hostile}%`);
  });

  it('filters by board, assignee, label and completion', () => {
    const open = render(
      buildSearchConditions(
        criteria({ boardId: BOARD, assigneeId: USER, labelId: LABEL, completed: false }),
      ),
    );
    expect(open.sql).toContain('c.board_id = $2::uuid');
    expect(open.sql).toContain('sa.user_id = $3::uuid');
    expect(open.sql).toContain('sl.label_id = $4::uuid');
    expect(open.sql).toContain('c.completed_at IS NULL');
    expect(open.values).toEqual([WS, BOARD, USER, LABEL]);

    const done = render(buildSearchConditions(criteria({ completed: true })));
    expect(done.sql).toContain('c.completed_at IS NOT NULL');
  });

  it('implements the due semantics of spec 8.8', () => {
    const overdue = render(buildSearchConditions(criteria({ due: 'overdue' })));
    expect(overdue.sql).toContain('c.due_at < $2::timestamptz AND c.completed_at IS NULL');
    expect(overdue.values).toEqual([WS, NOW]);

    const day = render(buildSearchConditions(criteria({ due: 'next24h' })));
    expect(day.sql).toContain('c.due_at >= $2::timestamptz AND c.due_at < $3::timestamptz');
    expect(day.values).toEqual([WS, NOW, new Date('2026-12-11T10:00:00.000Z')]);

    const week = render(buildSearchConditions(criteria({ due: 'next7d' })));
    expect(week.values).toEqual([WS, NOW, new Date('2026-12-17T10:00:00.000Z')]);

    const none = render(buildSearchConditions(criteria({ due: 'none' })));
    expect(none.sql).toContain('c.due_at IS NULL');
  });

  it('applies the keyset cursor on (updated_at, id)', () => {
    const date = new Date('2026-12-09T08:00:00.000Z');
    const { sql, values } = render(
      buildSearchConditions(criteria({ cursor: { date, id: BOARD } })),
    );
    expect(sql).toContain('(c.updated_at, c.id) < ($2::timestamptz, $3::uuid)');
    expect(values).toEqual([WS, date, BOARD]);
  });
});

describe('findCardSearchRows', () => {
  it('runs one parameterised query ordered by updated_at DESC, id DESC with the limit bound', async () => {
    const queryRaw = jest.fn().mockResolvedValue([]);
    await findCardSearchRows({ $queryRaw: queryRaw } as never, criteria({ take: 21 }));
    const query = queryRaw.mock.calls[0]![0] as Prisma.Sql;
    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect(query.sql).toContain('ORDER BY c.updated_at DESC, c.id DESC');
    expect(query.sql).toContain('JOIN boards b ON b.id = c.board_id');
    expect(query.values).toEqual([WS, 21]);
  });
});
