import { Logger } from '@nestjs/common';
import { ErrorCode } from '@taskflow/shared';
import { AppError } from '../common/errors/app-error';
import { loadAppConfig } from '../config/app-config';
import type { DomainEvents } from '../events/domain-events.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { UserWithAccounts } from '../users/user.mapper';
import type { AccessTokenService } from './access-token.service';
import { AuthService } from './auth.service';
import type { GoogleProfile } from './google/google-profile';
import type { PasswordService } from './password.service';
import type { RefreshTokenService } from './refresh-token.service';

const baseEnv = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://unused',
  WEB_URL: 'http://localhost:5173',
  CORS_ORIGINS: 'http://localhost:5173',
  JWT_ACCESS_SECRET: 'unit-test-secret-unit-test-secret-1234',
  DEMO_USER_EMAIL: 'demo@taskflow.test',
};

const NOW = new Date('2026-12-12T08:00:00.000Z');
const meta = { userAgent: 'jest', ip: '127.0.0.1' };

function makeUser(overrides: Partial<UserWithAccounts> = {}): UserWithAccounts {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    email: 'an@example.com',
    name: 'An',
    passwordHash: 'scrypt$16384$8$1$c2FsdA==$aGFzaA==',
    avatarUrl: null,
    locale: 'vi',
    emailVerifiedAt: null,
    emailNotifications: true,
    createdAt: NOW,
    updatedAt: NOW,
    oauthAccounts: [],
    ...overrides,
  };
}

const googleProfile: GoogleProfile = {
  sub: 'google-sub-1',
  email: 'an@example.com',
  emailVerified: true,
  name: 'An Google',
  avatarUrl: 'https://lh3.googleusercontent.com/a/photo',
};

function uniqueViolation(): Error {
  const error = new Error('Unique constraint failed');
  error.name = 'PrismaClientKnownRequestError';
  Object.assign(error, { code: 'P2002' });
  return error;
}

function setup(env: Record<string, string> = {}) {
  const config = loadAppConfig({ ...baseEnv, ...env });
  const tx = {
    user: {
      create: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
      findUniqueOrThrow: jest.fn(),
    },
    oAuthAccount: { create: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    user: { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn() },
    oAuthAccount: { findUnique: jest.fn().mockResolvedValue(null) },
    $transaction: jest.fn((fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  const passwords = {
    hash: jest.fn().mockResolvedValue('scrypt$hashed'),
    verify: jest.fn().mockResolvedValue(false),
  };
  const refreshTokens = {
    issue: jest.fn().mockResolvedValue({ token: 'raw-refresh', expiresAt: NOW, familyId: 'f1' }),
    rotate: jest.fn(),
    revokeFamilyOf: jest.fn().mockResolvedValue(1),
    revokeAllForUser: jest.fn().mockResolvedValue(2),
  };
  const accessTokens = { sign: jest.fn().mockResolvedValue('access-token') };
  const events = { emit: jest.fn() };
  const service = new AuthService(
    prisma as unknown as PrismaService,
    config,
    passwords as unknown as PasswordService,
    refreshTokens as unknown as RefreshTokenService,
    accessTokens as unknown as AccessTokenService,
    events as unknown as DomainEvents,
  );
  return { service, prisma, tx, passwords, refreshTokens, accessTokens, events };
}

async function expectCode(promise: Promise<unknown>, code: ErrorCode): Promise<void> {
  const error: unknown = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
}

beforeEach(() => {
  jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('AuthService.handleGoogleProfile', () => {
  it('creates a Google-only user for a new e-mail and emits user.registered after commit', async () => {
    const { service, prisma, tx, events, refreshTokens } = setup();
    const created = makeUser({
      passwordHash: null,
      emailVerifiedAt: NOW,
      avatarUrl: googleProfile.avatarUrl,
      oauthAccounts: [{ provider: 'GOOGLE' }],
    });
    tx.user.create.mockResolvedValue({ id: created.id });
    tx.user.findUniqueOrThrow.mockResolvedValue(created);

    const result = await service.handleGoogleProfile(googleProfile);

    expect(result).toEqual({ ok: true, user: created, created: true, notice: null });
    const data = tx.user.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      email: 'an@example.com',
      name: 'An Google',
      passwordHash: null,
      avatarUrl: googleProfile.avatarUrl,
    });
    expect(data.emailVerifiedAt).toBeInstanceOf(Date);
    expect(tx.oAuthAccount.create).toHaveBeenCalledWith({
      data: { userId: created.id, provider: 'GOOGLE', providerAccountId: 'google-sub-1' },
    });
    expect(events.emit).toHaveBeenCalledWith(
      'user.registered',
      expect.objectContaining({
        actorId: created.id,
        workspaceId: null,
        boardId: null,
        via: 'GOOGLE',
        user: { id: created.id, email: created.email, name: created.name },
      }),
    );
    // Emitted only once the transaction resolved.
    const txDone = prisma.$transaction.mock.results[0]?.value as Promise<unknown>;
    await expect(txDone).resolves.toBe(created);
    expect(events.emit.mock.invocationCallOrder[0]).toBeGreaterThan(
      tx.user.findUniqueOrThrow.mock.invocationCallOrder[0] ?? Infinity,
    );
    expect(refreshTokens.revokeAllForUser).not.toHaveBeenCalled();
  });

  it('returns the already linked user without changing anything', async () => {
    const { service, prisma, events, refreshTokens } = setup();
    const linked = makeUser({ emailVerifiedAt: NOW, oauthAccounts: [{ provider: 'GOOGLE' }] });
    prisma.oAuthAccount.findUnique.mockResolvedValue({ user: linked });

    const result = await service.handleGoogleProfile(googleProfile);

    expect(result).toEqual({ ok: true, user: linked, created: false, notice: null });
    expect(prisma.oAuthAccount.findUnique.mock.calls[0][0].where).toEqual({
      provider_providerAccountId: { provider: 'GOOGLE', providerAccountId: 'google-sub-1' },
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(refreshTokens.revokeAllForUser).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('email_verified = false -> OAUTH_EMAIL_UNVERIFIED, nothing created or linked', async () => {
    const { service, prisma, events } = setup();

    const result = await service.handleGoogleProfile({ ...googleProfile, emailVerified: false });

    expect(result).toEqual({ ok: false, error: 'OAUTH_EMAIL_UNVERIFIED' });
    expect(prisma.oAuthAccount.findUnique).not.toHaveBeenCalled();
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('linking to a user with emailVerifiedAt = null disables the password and revokes every session', async () => {
    const { service, prisma, tx, refreshTokens, events } = setup();
    const existing = makeUser({ emailVerifiedAt: null });
    const linked = makeUser({
      passwordHash: null,
      emailVerifiedAt: NOW,
      oauthAccounts: [{ provider: 'GOOGLE' }],
    });
    prisma.user.findUnique.mockResolvedValue(existing);
    tx.user.findUniqueOrThrow.mockResolvedValue(linked);

    const result = await service.handleGoogleProfile(googleProfile);

    expect(result).toEqual({ ok: true, user: linked, created: false, notice: 'PASSWORD_DISABLED' });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.oAuthAccount.create).toHaveBeenCalledWith({
      data: { userId: existing.id, provider: 'GOOGLE', providerAccountId: 'google-sub-1' },
    });
    const update = tx.user.update.mock.calls[0][0];
    expect(update.where).toEqual({ id: existing.id });
    expect(update.data.passwordHash).toBeNull();
    expect(update.data.emailVerifiedAt).toBeInstanceOf(Date);
    // Same transaction client: all three writes commit or roll back together.
    expect(refreshTokens.revokeAllForUser).toHaveBeenCalledWith(existing.id, tx, expect.any(Date));
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('linking to an already verified user keeps the password and the sessions', async () => {
    const { service, prisma, tx, refreshTokens } = setup();
    const existing = makeUser({ emailVerifiedAt: new Date('2026-01-01T00:00:00.000Z') });
    const linked = { ...existing, oauthAccounts: [{ provider: 'GOOGLE' as const }] };
    prisma.user.findUnique.mockResolvedValue(existing);
    tx.user.findUniqueOrThrow.mockResolvedValue(linked);

    const result = await service.handleGoogleProfile(googleProfile);

    expect(result).toEqual({ ok: true, user: linked, created: false, notice: null });
    expect(tx.oAuthAccount.create).toHaveBeenCalledTimes(1);
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(refreshTokens.revokeAllForUser).not.toHaveBeenCalled();
  });

  it('refuses to link when the user already has another Google account', async () => {
    const { service, prisma } = setup();
    prisma.user.findUnique.mockResolvedValue(
      makeUser({ emailVerifiedAt: NOW, oauthAccounts: [{ provider: 'GOOGLE' }] }),
    );

    await expect(service.handleGoogleProfile(googleProfile)).resolves.toEqual({
      ok: false,
      error: 'OAUTH_FAILED',
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('maps a unique violation from a concurrent callback to OAUTH_FAILED', async () => {
    const { service, tx } = setup();
    tx.user.create.mockRejectedValue(uniqueViolation());

    await expect(service.handleGoogleProfile(googleProfile)).resolves.toEqual({
      ok: false,
      error: 'OAUTH_FAILED',
    });
  });
});

describe('AuthService.register', () => {
  const input = {
    name: 'An',
    email: 'an@example.com',
    password: 'secret123',
    locale: 'en' as const,
  };

  it('hashes the password, stores the locale, emits user.registered and opens a session', async () => {
    const { service, prisma, passwords, events, refreshTokens } = setup();
    const user = makeUser({ locale: 'en', passwordHash: 'scrypt$hashed' });
    prisma.user.create.mockResolvedValue(user);

    const session = await service.register(input, meta);

    expect(passwords.hash).toHaveBeenCalledWith('secret123');
    expect(prisma.user.create.mock.calls[0][0].data).toEqual({
      email: 'an@example.com',
      name: 'An',
      passwordHash: 'scrypt$hashed',
      locale: 'en',
    });
    expect(events.emit).toHaveBeenCalledWith(
      'user.registered',
      expect.objectContaining({
        via: 'PASSWORD',
        user: { id: user.id, email: user.email, name: 'An' },
      }),
    );
    expect(refreshTokens.issue).toHaveBeenCalledWith(user.id, meta, {});
    expect(session.refreshToken).toBe('raw-refresh');
    expect(session.body.accessToken).toBe('access-token');
    expect(session.body.user).toMatchObject({
      email: 'an@example.com',
      hasPassword: true,
      locale: 'en',
    });
  });

  it('existing e-mail -> 409 EMAIL_TAKEN', async () => {
    const { service, prisma, events } = setup();
    prisma.user.findUnique.mockResolvedValue({ id: 'someone' });
    await expectCode(service.register(input, meta), ErrorCode.EMAIL_TAKEN);
    expect(prisma.user.create).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('concurrent duplicate (P2002) -> 409 EMAIL_TAKEN', async () => {
    const { service, prisma } = setup();
    prisma.user.create.mockRejectedValue(uniqueViolation());
    await expectCode(service.register(input, meta), ErrorCode.EMAIL_TAKEN);
  });
});

describe('AuthService.login', () => {
  const input = { email: 'an@example.com', password: 'secret123' };

  it('opens a new session for valid credentials', async () => {
    const { service, prisma, passwords, refreshTokens } = setup();
    const user = makeUser();
    prisma.user.findUnique.mockResolvedValue(user);
    passwords.verify.mockResolvedValue(true);

    const session = await service.login(input, meta);

    expect(passwords.verify).toHaveBeenCalledWith('secret123', user.passwordHash);
    expect(refreshTokens.issue).toHaveBeenCalledWith(user.id, meta, { requirePassword: true });
    expect(session.body.user.id).toBe(user.id);
  });

  it('wrong password -> INVALID_CREDENTIALS', async () => {
    const { service, prisma } = setup();
    prisma.user.findUnique.mockResolvedValue(makeUser());
    await expectCode(service.login(input, meta), ErrorCode.INVALID_CREDENTIALS);
  });

  it('unknown e-mail -> INVALID_CREDENTIALS after a dummy verify', async () => {
    const { service, passwords, refreshTokens } = setup();
    await expectCode(service.login(input, meta), ErrorCode.INVALID_CREDENTIALS);
    expect(passwords.verify).toHaveBeenCalledWith('secret123', null);
    expect(refreshTokens.issue).not.toHaveBeenCalled();
  });

  it('Google-only account (no password) -> the same INVALID_CREDENTIALS', async () => {
    const { service, prisma, passwords } = setup();
    prisma.user.findUnique.mockResolvedValue(makeUser({ passwordHash: null }));
    await expectCode(service.login(input, meta), ErrorCode.INVALID_CREDENTIALS);
    expect(passwords.verify).toHaveBeenCalledWith('secret123', null);
  });
});

describe('AuthService.demoLogin', () => {
  it('DEMO_MODE=false -> 404 NOT_FOUND without touching the database', async () => {
    const { service, prisma } = setup({ DEMO_MODE: 'false' });
    await expectCode(service.demoLogin(meta), ErrorCode.NOT_FOUND);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('DEMO_MODE=true but the demo user is not seeded -> 404 NOT_FOUND', async () => {
    const { service } = setup({ DEMO_MODE: 'true' });
    await expectCode(service.demoLogin(meta), ErrorCode.NOT_FOUND);
  });

  it('DEMO_MODE=true logs in as DEMO_USER_EMAIL', async () => {
    const { service, prisma, refreshTokens } = setup({ DEMO_MODE: 'true' });
    const demo = makeUser({ email: 'demo@taskflow.test' });
    prisma.user.findUnique.mockResolvedValue(demo);

    const session = await service.demoLogin(meta);

    expect(prisma.user.findUnique.mock.calls[0][0].where).toEqual({ email: 'demo@taskflow.test' });
    expect(refreshTokens.issue).toHaveBeenCalledWith(demo.id, meta, {});
    expect(session.body.user.email).toBe('demo@taskflow.test');
  });
});

describe('AuthService.refresh / logout', () => {
  it('missing cookie -> REFRESH_TOKEN_INVALID', async () => {
    const { service, refreshTokens } = setup();
    await expectCode(service.refresh(null, meta), ErrorCode.REFRESH_TOKEN_INVALID);
    expect(refreshTokens.rotate).not.toHaveBeenCalled();
  });

  it('returns a new access token and the rotated refresh token', async () => {
    const { service, refreshTokens, accessTokens } = setup();
    const user = makeUser();
    refreshTokens.rotate.mockResolvedValue({ token: 'next', expiresAt: NOW, familyId: 'f', user });

    const session = await service.refresh('current', meta);

    expect(accessTokens.sign).toHaveBeenCalledWith(user);
    expect(session).toEqual({
      body: { accessToken: 'access-token', user: expect.objectContaining({ id: user.id }) },
      refreshToken: 'next',
    });
  });

  it('logout without a cookie is a no-op', async () => {
    const { service, refreshTokens } = setup();
    await service.logout(null);
    expect(refreshTokens.revokeFamilyOf).not.toHaveBeenCalled();
  });

  it('logout revokes the whole refresh family of the cookie (Q19)', async () => {
    const { service, refreshTokens } = setup();
    await service.logout('current');
    expect(refreshTokens.revokeFamilyOf).toHaveBeenCalledWith('current');
  });
});
