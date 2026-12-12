import { Logger } from '@nestjs/common';
import { ErrorCode } from '@taskflow/shared';
import { AppError } from '../common/errors/app-error';
import { loadAppConfig } from '../config/app-config';
import type { Prisma } from '../generated/prisma/client';
import type { PrismaService, PrismaTx } from '../prisma/prisma.service';
import {
  generateRefreshToken,
  hashRefreshToken,
  lockActiveFamilySql,
  lockActiveUserTokensSql,
  RefreshTokenService,
} from './refresh-token.service';

const config = loadAppConfig({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://unused',
  WEB_URL: 'http://localhost:5173',
  CORS_ORIGINS: 'http://localhost:5173',
  JWT_ACCESS_SECRET: 'unit-test-secret-unit-test-secret-1234',
  REFRESH_TOKEN_TTL_DAYS: '7',
});

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-12T08:00:00.000Z');
const FAMILY = '00000000-0000-4000-8000-0000000000f1';
const USER_ID = '00000000-0000-4000-8000-000000000001';
const meta = { userAgent: 'jest', ip: '127.0.0.1' };
const user = {
  id: USER_ID,
  email: 'a@example.com',
  name: 'A',
  passwordHash: null,
  avatarUrl: null,
  locale: 'vi',
  emailVerifiedAt: null,
  createdAt: NOW,
  updatedAt: NOW,
  oauthAccounts: [],
};

/**
 * `prisma` (outside any transaction) and `tx` (inside `$transaction`) are separate mocks, so the
 * tests can tell where a statement ran. `order` records the statements in execution order.
 */
function setup() {
  const order: string[] = [];
  /** What the transaction reads: the presented token after the lock, and active family tokens. */
  const db: { locked: LockedState | null; alive: number } = {
    locked: lockedState(null, null),
    alive: 1,
  };
  const track =
    <T>(name: string, value: () => T) =>
    (_args: StatementArgs) => {
      order.push(name);
      return Promise.resolve(value());
    };
  const txToken = {
    findUnique: jest.fn(track('tx.findUnique', () => db.locked)),
    create: jest.fn(track('tx.create', () => ({ id: 'new-token-id' }))),
    update: jest.fn(track('tx.update', () => ({}))),
    updateMany: jest.fn(track('tx.updateMany', () => ({ count: 2 }))),
    count: jest.fn(track('tx.count', () => db.alive)),
  };
  const tx = {
    refreshToken: txToken,
    $queryRaw: jest.fn((_sql: Prisma.Sql) => {
      order.push('tx.lock');
      return Promise.resolve([]);
    }),
  };
  const prismaToken = {
    findUnique: jest.fn(),
    create: jest.fn().mockResolvedValue({ id: 'new-token-id' }),
    updateMany: jest.fn(),
    deleteMany: jest.fn().mockResolvedValue({ count: 3 }),
  };
  const prisma = {
    refreshToken: prismaToken,
    $transaction: jest.fn(async (fn: (client: typeof tx) => Promise<unknown>) => {
      order.push('begin');
      const result = await fn(tx);
      order.push('commit');
      return result;
    }),
  };
  const service = new RefreshTokenService(prisma as unknown as PrismaService, config);
  return { service, prisma, prismaToken, tx, txToken, order, db };
}

function storedToken(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'old-token-id',
    userId: user.id,
    familyId: FAMILY,
    expiresAt: new Date(NOW.getTime() + 3 * DAY),
    user,
    ...overrides,
  };
}

/** Shape of the Prisma call arguments the tests inspect. */
interface StatementArgs {
  where?: unknown;
  data?: Record<string, unknown>;
  select?: unknown;
}

interface LockedState {
  revokedAt: Date | null;
  replacedById: string | null;
}

/** State of the presented token as read again inside the transaction, after the lock. */
function lockedState(revokedAgoMs: number | null, replacedById: string | null): LockedState {
  return {
    revokedAt: revokedAgoMs === null ? null : new Date(NOW.getTime() - revokedAgoMs),
    replacedById,
  };
}

function lockSql(queryRaw: jest.Mock<Promise<unknown[]>, [Prisma.Sql]>, call = 0): Prisma.Sql {
  return queryRaw.mock.calls[call]![0];
}

async function expectCode(promise: Promise<unknown>, code: ErrorCode): Promise<void> {
  const error: unknown = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
}

let warn: jest.SpyInstance;
beforeEach(() => {
  warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('family / user lock SQL', () => {
  it('locks only the active rows of the family, parameterised, in id order', () => {
    const sql = lockActiveFamilySql(FAMILY);
    expect(sql.text).toMatch(
      /FROM refresh_tokens\s+WHERE family_id = \$1::uuid AND revoked_at IS NULL/,
    );
    expect(sql.text).toMatch(/ORDER BY id\s+FOR UPDATE$/);
    expect(sql.values).toEqual([FAMILY]);
  });

  it('locks only the active rows of the user, parameterised, in id order', () => {
    const sql = lockActiveUserTokensSql(USER_ID);
    expect(sql.text).toMatch(/WHERE user_id = \$1::uuid AND revoked_at IS NULL/);
    expect(sql.text).toMatch(/ORDER BY id\s+FOR UPDATE$/);
    expect(sql.values).toEqual([USER_ID]);
  });
});

describe('RefreshTokenService', () => {
  it('generates 32-byte base64url tokens and stores only their sha256', async () => {
    const { service, prismaToken } = setup();
    const issued = await service.issue(user.id, meta, { now: NOW });

    expect(issued.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(issued.token, 'base64url')).toHaveLength(32);
    const data = prismaToken.create.mock.calls[0][0].data;
    expect(data.tokenHash).toBe(hashRefreshToken(issued.token));
    expect(data.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(prismaToken.create.mock.calls)).not.toContain(issued.token);
    expect(data.expiresAt).toEqual(new Date(NOW.getTime() + 7 * DAY));
    expect(data.familyId).toEqual(issued.familyId);
  });

  it('starts a new family on every login', async () => {
    const { service } = setup();
    const a = await service.issue(user.id, meta);
    const b = await service.issue(user.id, meta);
    expect(a.familyId).not.toBe(b.familyId);
  });

  it('issue() options: continue a family on a given client', async () => {
    const { service, prismaToken, tx, txToken } = setup();
    const issued = await service.issue(user.id, meta, {
      db: tx as unknown as PrismaTx,
      familyId: FAMILY,
      now: NOW,
    });
    expect(issued.familyId).toBe(FAMILY);
    expect(prismaToken.create).not.toHaveBeenCalled();
    expect(txToken.create.mock.calls[0]![0].data).toMatchObject({ familyId: FAMILY });
  });

  describe('rotate', () => {
    it('locks the family, re-reads the token, then creates the successor and revokes the old one', async () => {
      const { service, prismaToken, tx, txToken, order } = setup();
      const raw = generateRefreshToken();
      prismaToken.findUnique.mockResolvedValue(storedToken());

      const result = await service.rotate(raw, meta, NOW);

      expect(prismaToken.findUnique.mock.calls[0][0].where).toEqual({
        tokenHash: hashRefreshToken(raw),
      });
      expect(order).toEqual([
        'begin',
        'tx.lock',
        'tx.findUnique',
        'tx.create',
        'tx.update',
        'commit',
      ]);
      expect(lockSql(tx.$queryRaw).values).toEqual([FAMILY]);
      expect(txToken.findUnique.mock.calls[0]![0].where).toEqual({ id: 'old-token-id' });
      const created = txToken.create.mock.calls[0]![0].data ?? {};
      expect(created.familyId).toBe(FAMILY);
      expect(created.userId).toBe(user.id);
      expect(created.tokenHash).toBe(hashRefreshToken(result.token));
      // Sliding expiry: TTL counted from this refresh.
      expect(created.expiresAt).toEqual(new Date(NOW.getTime() + 7 * DAY));
      expect(txToken.update).toHaveBeenCalledWith({
        where: { id: 'old-token-id' },
        data: { revokedAt: NOW, replacedById: 'new-token-id' },
      });
      expect(result.token).not.toBe(raw);
      expect(result.familyId).toBe(FAMILY);
      expect(result.user).toBe(user);
    });

    it('reuse outside the grace period revokes the whole family under the lock -> REFRESH_TOKEN_REUSED', async () => {
      const { service, prismaToken, txToken, order, db } = setup();
      const raw = generateRefreshToken();
      prismaToken.findUnique.mockResolvedValue(storedToken());
      db.locked = lockedState(11_000, 'next-token-id');

      await expectCode(service.rotate(raw, meta, NOW), ErrorCode.REFRESH_TOKEN_REUSED);

      // The revocation is inside the transaction that holds the family lock, in a statement of
      // its own (fresh READ COMMITTED snapshot: it also sees a successor committed meanwhile).
      expect(order).toEqual([
        'begin',
        'tx.lock',
        'tx.findUnique',
        'tx.count',
        'tx.updateMany',
        'commit',
      ]);
      expect(txToken.count).toHaveBeenCalledWith({
        where: { familyId: FAMILY, revokedAt: null, expiresAt: { gt: NOW } },
      });
      expect(txToken.updateMany).toHaveBeenCalledWith({
        where: { familyId: FAMILY, revokedAt: null },
        data: { revokedAt: NOW },
      });
      expect(txToken.create).not.toHaveBeenCalled();
      expect(prismaToken.updateMany).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledWith({
        event: 'refresh_token_reused',
        userId: user.id,
        familyId: FAMILY,
      });
      expect(JSON.stringify(warn.mock.calls)).not.toContain(raw);
    });

    it('reuse inside the 10 s grace period -> REFRESH_TOKEN_ROTATED, nothing revoked', async () => {
      const { service, prismaToken, txToken, db } = setup();
      prismaToken.findUnique.mockResolvedValue(storedToken());
      db.locked = lockedState(5_000, 'next-token-id');

      await expectCode(
        service.rotate(generateRefreshToken(), meta, NOW),
        ErrorCode.REFRESH_TOKEN_ROTATED,
      );
      expect(txToken.updateMany).not.toHaveBeenCalled();
      expect(txToken.create).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
    });

    it.each([
      ['outside', 60_000],
      ['inside', 2_000],
    ])(
      'rotated token replayed after logout (family dead), %s the grace period -> INVALID, no reuse alarm',
      async (_label, revokedAgoMs) => {
        const { service, prismaToken, txToken, db } = setup();
        prismaToken.findUnique.mockResolvedValue(storedToken());
        db.locked = lockedState(revokedAgoMs, 'next-token-id');
        db.alive = 0;

        await expectCode(
          service.rotate(generateRefreshToken(), meta, NOW),
          ErrorCode.REFRESH_TOKEN_INVALID,
        );
        expect(txToken.updateMany).not.toHaveBeenCalled();
        expect(txToken.create).not.toHaveBeenCalled();
        expect(warn).not.toHaveBeenCalled();
      },
    );

    it('token revoked without successor (logout, session revocation) -> INVALID, family untouched', async () => {
      const { service, prismaToken, txToken, db } = setup();
      prismaToken.findUnique.mockResolvedValue(storedToken());
      db.locked = lockedState(60_000, null);

      await expectCode(
        service.rotate(generateRefreshToken(), meta, NOW),
        ErrorCode.REFRESH_TOKEN_INVALID,
      );
      expect(txToken.updateMany).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
    });

    describe('decides on the state read after the lock (concurrency)', () => {
      it('lost a race against a parallel refresh of the same cookie -> ROTATED, no second successor', async () => {
        const { service, prismaToken, txToken, db } = setup();
        // Active when read without the lock, rotated by the other request once the lock is ours.
        prismaToken.findUnique.mockResolvedValue(storedToken());
        db.locked = lockedState(0, 'winner-token-id');

        await expectCode(
          service.rotate(generateRefreshToken(), meta, NOW),
          ErrorCode.REFRESH_TOKEN_ROTATED,
        );
        expect(txToken.create).not.toHaveBeenCalled();
        expect(txToken.update).not.toHaveBeenCalled();
      });

      it('lost a race against logout of the family -> INVALID, no successor created', async () => {
        const { service, prismaToken, txToken, db } = setup();
        prismaToken.findUnique.mockResolvedValue(storedToken());
        db.locked = lockedState(0, null);

        await expectCode(
          service.rotate(generateRefreshToken(), meta, NOW),
          ErrorCode.REFRESH_TOKEN_INVALID,
        );
        expect(txToken.create).not.toHaveBeenCalled();
      });

      it('row deleted meanwhile -> INVALID', async () => {
        const { service, prismaToken, txToken, db } = setup();
        prismaToken.findUnique.mockResolvedValue(storedToken());
        db.locked = null;
        await expectCode(
          service.rotate(generateRefreshToken(), meta, NOW),
          ErrorCode.REFRESH_TOKEN_INVALID,
        );
        expect(txToken.create).not.toHaveBeenCalled();
      });
    });

    it('expired token -> REFRESH_TOKEN_INVALID without a transaction', async () => {
      const { service, prisma, prismaToken } = setup();
      prismaToken.findUnique.mockResolvedValue(
        storedToken({ expiresAt: new Date(NOW.getTime() - 1) }),
      );

      await expectCode(
        service.rotate(generateRefreshToken(), meta, NOW),
        ErrorCode.REFRESH_TOKEN_INVALID,
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('unknown token -> REFRESH_TOKEN_INVALID', async () => {
      const { service, prisma, prismaToken } = setup();
      prismaToken.findUnique.mockResolvedValue(null);
      await expectCode(
        service.rotate(generateRefreshToken(), meta, NOW),
        ErrorCode.REFRESH_TOKEN_INVALID,
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('malformed token -> REFRESH_TOKEN_INVALID without a database lookup', async () => {
      const { service, prismaToken } = setup();
      await expectCode(service.rotate('not a token', meta, NOW), ErrorCode.REFRESH_TOKEN_INVALID);
      expect(prismaToken.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('revokeFamilyOf (logout, Q19)', () => {
    it.each([
      ['active', null],
      ['already rotated (a parallel refresh created a successor)', new Date(NOW.getTime() - 1)],
    ])(
      'revokes every active token of the family of a %s token, under the family lock',
      async (_label, revokedAt) => {
        const { service, prismaToken, tx, txToken, order } = setup();
        const raw = generateRefreshToken();
        prismaToken.findUnique.mockResolvedValue({ familyId: FAMILY, revokedAt });

        await expect(service.revokeFamilyOf(raw, NOW)).resolves.toBe(2);

        expect(prismaToken.findUnique).toHaveBeenCalledWith({
          where: { tokenHash: hashRefreshToken(raw) },
          select: { familyId: true },
        });
        expect(order).toEqual(['begin', 'tx.lock', 'tx.updateMany', 'commit']);
        expect(lockSql(tx.$queryRaw).values).toEqual([FAMILY]);
        expect(txToken.updateMany).toHaveBeenCalledWith({
          where: { familyId: FAMILY, revokedAt: null },
          data: { revokedAt: NOW },
        });
      },
    );

    it('unknown token: nothing revoked', async () => {
      const { service, prisma, prismaToken } = setup();
      prismaToken.findUnique.mockResolvedValue(null);
      await expect(service.revokeFamilyOf(generateRefreshToken(), NOW)).resolves.toBe(0);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('malformed token: no lookup, nothing revoked', async () => {
      const { service, prisma, prismaToken } = setup();
      await expect(service.revokeFamilyOf('garbage')).resolves.toBe(0);
      expect(prismaToken.findUnique).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  it('revokeAllForUser() locks the active rows of the user in the caller transaction, then revokes', async () => {
    const { service, tx, txToken, order } = setup();
    await expect(service.revokeAllForUser(USER_ID, tx as unknown as PrismaTx, NOW)).resolves.toBe(
      2,
    );
    expect(order).toEqual(['tx.lock', 'tx.updateMany']);
    expect(lockSql(tx.$queryRaw).values).toEqual([USER_ID]);
    expect(txToken.updateMany).toHaveBeenCalledWith({
      where: { userId: USER_ID, revokedAt: null },
      data: { revokedAt: NOW },
    });
  });

  it('deleteExpired() removes rows expired for more than 7 days', async () => {
    const { service, prismaToken } = setup();
    await expect(service.deleteExpired(NOW)).resolves.toBe(3);
    expect(prismaToken.deleteMany).toHaveBeenCalledWith({
      where: { expiresAt: { lt: new Date(NOW.getTime() - 7 * DAY) } },
    });
  });
});
