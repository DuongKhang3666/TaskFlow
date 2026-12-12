import { Logger } from '@nestjs/common';
import { ErrorCode } from '@taskflow/shared';
import { AppError } from '../common/errors/app-error';
import { loadAppConfig } from '../config/app-config';
import type { PrismaService } from '../prisma/prisma.service';
import {
  generateRefreshToken,
  hashRefreshToken,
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
const meta = { userAgent: 'jest', ip: '127.0.0.1' };
const user = {
  id: 'user-1',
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

function setup() {
  const refreshToken = {
    findUnique: jest.fn(),
    create: jest.fn().mockResolvedValue({ id: 'new-token-id' }),
    update: jest.fn().mockResolvedValue({}),
    updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    deleteMany: jest.fn().mockResolvedValue({ count: 3 }),
  };
  const prisma = {
    refreshToken,
    $transaction: jest.fn((fn: (tx: unknown) => Promise<unknown>) => fn({ refreshToken })),
  };
  const service = new RefreshTokenService(prisma as unknown as PrismaService, config);
  return { service, prisma, refreshToken };
}

function storedToken(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'old-token-id',
    userId: user.id,
    familyId: 'family-1',
    expiresAt: new Date(NOW.getTime() + 3 * DAY),
    revokedAt: null,
    replacedById: null,
    user,
    ...overrides,
  };
}

async function expectCode(promise: Promise<unknown>, code: ErrorCode): Promise<void> {
  const error: unknown = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
}

describe('RefreshTokenService', () => {
  it('generates 32-byte base64url tokens and stores only their sha256', async () => {
    const { service, refreshToken } = setup();
    const issued = await service.issue(user.id, meta, undefined, undefined, NOW);

    expect(issued.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(issued.token, 'base64url')).toHaveLength(32);
    const data = refreshToken.create.mock.calls[0][0].data;
    expect(data.tokenHash).toBe(hashRefreshToken(issued.token));
    expect(data.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(refreshToken.create.mock.calls)).not.toContain(issued.token);
    expect(data.expiresAt).toEqual(new Date(NOW.getTime() + 7 * DAY));
    expect(data.familyId).toEqual(issued.familyId);
  });

  it('starts a new family on every login', async () => {
    const { service } = setup();
    const a = await service.issue(user.id, meta);
    const b = await service.issue(user.id, meta);
    expect(a.familyId).not.toBe(b.familyId);
  });

  describe('rotate', () => {
    it('creates a new token in the same family and revokes the old one in a transaction', async () => {
      const { service, prisma, refreshToken } = setup();
      const raw = generateRefreshToken();
      refreshToken.findUnique.mockResolvedValue(storedToken());

      const result = await service.rotate(raw, meta, NOW);

      expect(refreshToken.findUnique.mock.calls[0][0].where).toEqual({
        tokenHash: hashRefreshToken(raw),
      });
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(refreshToken.updateMany).toHaveBeenCalledWith({
        where: { id: 'old-token-id', revokedAt: null },
        data: { revokedAt: NOW },
      });
      const created = refreshToken.create.mock.calls[0][0].data;
      expect(created.familyId).toBe('family-1');
      expect(created.userId).toBe(user.id);
      expect(created.tokenHash).toBe(hashRefreshToken(result.token));
      // Sliding expiry: TTL counted from this refresh.
      expect(created.expiresAt).toEqual(new Date(NOW.getTime() + 7 * DAY));
      expect(refreshToken.update).toHaveBeenCalledWith({
        where: { id: 'old-token-id' },
        data: { replacedById: 'new-token-id' },
      });
      expect(result.token).not.toBe(raw);
      expect(result.familyId).toBe('family-1');
      expect(result.user).toBe(user);
    });

    it('reuse outside the grace period revokes the whole family -> REFRESH_TOKEN_REUSED', async () => {
      const { service, prisma, refreshToken } = setup();
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const raw = generateRefreshToken();
      refreshToken.findUnique.mockResolvedValue(
        storedToken({
          revokedAt: new Date(NOW.getTime() - 11_000),
          replacedById: 'next-token-id',
        }),
      );

      await expectCode(service.rotate(raw, meta, NOW), ErrorCode.REFRESH_TOKEN_REUSED);
      expect(warn).toHaveBeenCalledWith({
        event: 'refresh_token_reused',
        userId: user.id,
        familyId: 'family-1',
      });
      expect(JSON.stringify(warn.mock.calls)).not.toContain(raw);
      warn.mockRestore();
      expect(refreshToken.updateMany).toHaveBeenCalledWith({
        where: { familyId: 'family-1', revokedAt: null },
        data: { revokedAt: NOW },
      });
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(refreshToken.create).not.toHaveBeenCalled();
    });

    it('reuse inside the 10 s grace period -> REFRESH_TOKEN_ROTATED, nothing revoked', async () => {
      const { service, refreshToken } = setup();
      refreshToken.findUnique.mockResolvedValue(
        storedToken({ revokedAt: new Date(NOW.getTime() - 5_000), replacedById: 'next-token-id' }),
      );

      await expectCode(
        service.rotate(generateRefreshToken(), meta, NOW),
        ErrorCode.REFRESH_TOKEN_ROTATED,
      );
      expect(refreshToken.updateMany).not.toHaveBeenCalled();
      expect(refreshToken.create).not.toHaveBeenCalled();
    });

    it('expired token -> REFRESH_TOKEN_INVALID', async () => {
      const { service, refreshToken } = setup();
      refreshToken.findUnique.mockResolvedValue(
        storedToken({ expiresAt: new Date(NOW.getTime() - 1) }),
      );

      await expectCode(
        service.rotate(generateRefreshToken(), meta, NOW),
        ErrorCode.REFRESH_TOKEN_INVALID,
      );
      expect(refreshToken.updateMany).not.toHaveBeenCalled();
    });

    it('unknown token -> REFRESH_TOKEN_INVALID', async () => {
      const { service, refreshToken } = setup();
      refreshToken.findUnique.mockResolvedValue(null);
      await expectCode(
        service.rotate(generateRefreshToken(), meta, NOW),
        ErrorCode.REFRESH_TOKEN_INVALID,
      );
    });

    it('malformed token -> REFRESH_TOKEN_INVALID without a database lookup', async () => {
      const { service, refreshToken } = setup();
      await expectCode(service.rotate('not a token', meta, NOW), ErrorCode.REFRESH_TOKEN_INVALID);
      expect(refreshToken.findUnique).not.toHaveBeenCalled();
    });

    it('token revoked by logout (no successor) -> REFRESH_TOKEN_INVALID, family untouched', async () => {
      const { service, refreshToken } = setup();
      refreshToken.findUnique.mockResolvedValue(
        storedToken({ revokedAt: new Date(NOW.getTime() - 60_000), replacedById: null }),
      );
      await expectCode(
        service.rotate(generateRefreshToken(), meta, NOW),
        ErrorCode.REFRESH_TOKEN_INVALID,
      );
      expect(refreshToken.updateMany).not.toHaveBeenCalled();
    });

    it('losing a concurrent rotation -> REFRESH_TOKEN_ROTATED, no new token', async () => {
      const { service, refreshToken } = setup();
      refreshToken.findUnique.mockResolvedValue(storedToken());
      refreshToken.updateMany.mockResolvedValue({ count: 0 });

      await expectCode(
        service.rotate(generateRefreshToken(), meta, NOW),
        ErrorCode.REFRESH_TOKEN_ROTATED,
      );
      expect(refreshToken.create).not.toHaveBeenCalled();
    });
  });

  it('revoke() only touches the given, still active token', async () => {
    const { service, refreshToken } = setup();
    const raw = generateRefreshToken();
    await service.revoke(raw, NOW);
    expect(refreshToken.updateMany).toHaveBeenCalledWith({
      where: { tokenHash: hashRefreshToken(raw), revokedAt: null },
      data: { revokedAt: NOW },
    });
  });

  it('revoke() ignores malformed tokens', async () => {
    const { service, refreshToken } = setup();
    await service.revoke('garbage');
    expect(refreshToken.updateMany).not.toHaveBeenCalled();
  });

  it('deleteExpired() removes rows expired for more than 7 days', async () => {
    const { service, refreshToken } = setup();
    await expect(service.deleteExpired(NOW)).resolves.toBe(3);
    expect(refreshToken.deleteMany).toHaveBeenCalledWith({
      where: { expiresAt: { lt: new Date(NOW.getTime() - 7 * DAY) } },
    });
  });
});
