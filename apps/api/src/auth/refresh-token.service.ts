import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ErrorCode } from '@taskflow/shared';
import { AppError } from '../common/errors/app-error';
import { AppConfig } from '../config/app-config';
import { Prisma } from '../generated/prisma/client';
import { PrismaService, type PrismaTx } from '../prisma/prisma.service';
import { USER_DTO_INCLUDE, type UserWithAccounts } from '../users/user.mapper';
import {
  DAY_MS,
  EXPIRED_TOKEN_RETENTION_MS,
  IP_MAX,
  REFRESH_GRACE_MS,
  REFRESH_TOKEN_BYTES,
  REFRESH_TOKEN_PATTERN,
  USER_AGENT_MAX,
} from './auth.constants';

/** Client information stored next to a refresh token (for a future "active sessions" page). */
export interface SessionMeta {
  userAgent: string | null;
  ip: string | null;
}

export interface IssuedRefreshToken {
  /** Raw opaque token: goes into the cookie only, never stored or logged. */
  token: string;
  expiresAt: Date;
  familyId: string;
}

export interface RotatedRefreshToken extends IssuedRefreshToken {
  user: UserWithAccounts;
}

export interface IssueOptions {
  /**
   * Password login: re-check under the user lock that the account still has a password, so a
   * login whose password was verified just before a Google link disabled it (spec 5.2, Q1) cannot
   * open a session after the link revoked every session. Fails with INVALID_CREDENTIALS.
   */
  requirePassword?: boolean;
  now?: Date;
}

/** What the locked part of `rotate` decided; errors are thrown only after the commit. */
type RotationOutcome =
  | { kind: 'rotated'; token: string; expiresAt: Date }
  | { kind: 'invalid' }
  | { kind: 'grace' }
  | { kind: 'reused' };

export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function generateRefreshToken(): string {
  return randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
}

function truncate(value: string | null, max: number): string | null {
  return value === null ? null : value.slice(0, max);
}

/**
 * Serialises every writer of a user's refresh tokens: issue, rotate, reuse revocation, logout and
 * session revocation (Google link) all start their transaction with this lock on the user row.
 * The user row always exists while the user has tokens (tokens cascade on delete), so the lock can
 * never come back empty; locking token rows cannot guarantee that, because a waiter skips a row
 * that was revoked meanwhile and never sees a successor inserted after its snapshot.
 * Every statement after the lock runs with a fresh READ COMMITTED snapshot, so it sees all writes
 * committed by the previous holder (including a successor token it inserted).
 * `FOR NO KEY UPDATE` does not conflict with the `FOR KEY SHARE` locks taken by foreign-key
 * inserts (refresh_tokens, memberships, ...), so only token writers wait for each other.
 * Returns `[]` when the user no longer exists.
 */
export function lockUserSql(userId: string): Prisma.Sql {
  return Prisma.sql`
    SELECT password_hash IS NOT NULL AS "hasPassword"
    FROM users
    WHERE id = ${userId}::uuid
    FOR NO KEY UPDATE`;
}

interface LockedUserRow {
  hasPassword: boolean;
}

/** Takes the per-user token lock inside `tx`; null when the user is gone. */
async function lockUser(tx: PrismaTx, userId: string): Promise<LockedUserRow | null> {
  const rows = await tx.$queryRaw<LockedUserRow[]>(lockUserSql(userId));
  return rows[0] ?? null;
}

const invalid = () =>
  new AppError(ErrorCode.REFRESH_TOKEN_INVALID, 'Refresh token is missing, expired or revoked');
const rotated = () =>
  new AppError(ErrorCode.REFRESH_TOKEN_ROTATED, 'Refresh token was just rotated; retry once');
const reused = () =>
  new AppError(ErrorCode.REFRESH_TOKEN_REUSED, 'Refresh token reuse detected; session revoked');
const invalidCredentials = () =>
  new AppError(ErrorCode.INVALID_CREDENTIALS, 'Invalid e-mail or password');

/**
 * Opaque rotating refresh tokens with reuse detection (spec 5.3, 10.1 S3).
 * The database only ever sees `sha256(token)`.
 */
@Injectable()
export class RefreshTokenService {
  private readonly logger = new Logger(RefreshTokenService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
  ) {}

  private expiresAt(now: Date): Date {
    return new Date(now.getTime() + this.config.env.REFRESH_TOKEN_TTL_DAYS * DAY_MS);
  }

  /** Starts a new family: one login = one family. */
  async issue(
    userId: string,
    meta: SessionMeta,
    opts: IssueOptions = {},
  ): Promise<IssuedRefreshToken> {
    const { requirePassword = false, now = new Date() } = opts;
    const token = generateRefreshToken();
    const expiresAt = this.expiresAt(now);
    const familyId = randomUUID();
    await this.prisma.$transaction(async (tx) => {
      const locked = await lockUser(tx, userId);
      if (!locked || (requirePassword && !locked.hasPassword)) {
        throw invalidCredentials();
      }
      await tx.refreshToken.create({
        data: {
          userId,
          familyId,
          tokenHash: hashRefreshToken(token),
          expiresAt,
          userAgent: truncate(meta.userAgent, USER_AGENT_MAX),
          ip: truncate(meta.ip, IP_MAX),
        },
        select: { id: true },
      });
    });
    return { token, expiresAt, familyId };
  }

  /**
   * Exchanges a valid token for a new one of the same family (sliding expiry).
   * - unknown / malformed / expired -> REFRESH_TOKEN_INVALID
   * - revoked, and the family has no active token any more (logout, reuse already detected,
   *   session revocation, expiry) -> REFRESH_TOKEN_INVALID (Q18, Q19)
   * - rotated less than 10 s ago, family alive -> REFRESH_TOKEN_ROTATED (nothing revoked)
   * - rotated earlier, family alive -> whole family revoked, REFRESH_TOKEN_REUSED
   *
   * The decision is taken inside a transaction that holds the user lock (`lockUserSql`), on the
   * token state read after the lock, so it cannot race a parallel rotation, logout or session
   * revocation.
   */
  async rotate(
    rawToken: string,
    meta: SessionMeta,
    now: Date = new Date(),
  ): Promise<RotatedRefreshToken> {
    if (!REFRESH_TOKEN_PATTERN.test(rawToken)) {
      throw invalid();
    }
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashRefreshToken(rawToken) },
      select: {
        id: true,
        userId: true,
        familyId: true,
        expiresAt: true,
        user: { include: USER_DTO_INCLUDE },
      },
    });
    if (!existing || existing.expiresAt.getTime() <= now.getTime()) {
      throw invalid();
    }
    const { id, userId, familyId } = existing;

    const outcome = await this.prisma.$transaction(async (tx): Promise<RotationOutcome> => {
      await lockUser(tx, userId);
      const current = await tx.refreshToken.findUnique({
        where: { id },
        select: { revokedAt: true, replacedById: true },
      });
      if (!current) {
        return { kind: 'invalid' };
      }
      if (current.revokedAt) {
        return this.classifyRevoked(tx, familyId, current.revokedAt, current.replacedById, now);
      }
      const token = generateRefreshToken();
      const expiresAt = this.expiresAt(now);
      const created = await tx.refreshToken.create({
        data: {
          userId,
          familyId,
          tokenHash: hashRefreshToken(token),
          expiresAt,
          userAgent: truncate(meta.userAgent, USER_AGENT_MAX),
          ip: truncate(meta.ip, IP_MAX),
        },
        select: { id: true },
      });
      await tx.refreshToken.update({
        where: { id },
        data: { revokedAt: now, replacedById: created.id },
      });
      return { kind: 'rotated', token, expiresAt };
    });

    switch (outcome.kind) {
      case 'rotated':
        return {
          token: outcome.token,
          expiresAt: outcome.expiresAt,
          familyId,
          user: existing.user,
        };
      case 'grace':
        throw rotated();
      case 'reused':
        this.logger.warn({ event: 'refresh_token_reused', userId, familyId });
        throw reused();
      case 'invalid':
        throw invalid();
    }
  }

  /** Runs under the user lock: a revoked token is a replay, a lost race or a dead session. */
  private async classifyRevoked(
    tx: PrismaTx,
    familyId: string,
    revokedAt: Date,
    replacedById: string | null,
    now: Date,
  ): Promise<RotationOutcome> {
    if (!replacedById) {
      return { kind: 'invalid' };
    }
    const alive = await tx.refreshToken.count({
      where: { familyId, revokedAt: null, expiresAt: { gt: now } },
    });
    if (alive === 0) {
      // Family already ended (logout, earlier reuse detection, expiry): nothing left to protect,
      // so a replayed rotated token is simply invalid rather than a new reuse alarm.
      return { kind: 'invalid' };
    }
    if (revokedAt.getTime() > now.getTime() - REFRESH_GRACE_MS) {
      return { kind: 'grace' };
    }
    await this.revokeActiveOfFamily(tx, familyId, now);
    return { kind: 'reused' };
  }

  /**
   * Logout (Q19): revokes every active token of the family of `rawToken`, whatever the state of
   * `rawToken` itself, so a successor created by a refresh that ran in parallel dies too.
   * Unknown or malformed tokens revoke nothing. Returns the number of revoked tokens.
   */
  async revokeFamilyOf(rawToken: string, now: Date = new Date()): Promise<number> {
    if (!REFRESH_TOKEN_PATTERN.test(rawToken)) {
      return 0;
    }
    const token = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashRefreshToken(rawToken) },
      select: { userId: true, familyId: true },
    });
    if (!token) {
      return 0;
    }
    const { userId, familyId } = token;
    return this.prisma.$transaction(async (tx) => {
      await lockUser(tx, userId);
      return this.revokeActiveOfFamily(tx, familyId, now);
    });
  }

  /** Caller must hold the user lock (separate statement: fresh snapshot after the lock wait). */
  private async revokeActiveOfFamily(tx: PrismaTx, familyId: string, now: Date): Promise<number> {
    const { count } = await tx.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: now },
    });
    return count;
  }

  /**
   * Ends every session of a user (e.g. when Google linking disables the password). Must run in the
   * caller's transaction so the user lock is held until the other writes of that transaction
   * commit.
   */
  async revokeAllForUser(userId: string, tx: PrismaTx, now: Date = new Date()): Promise<number> {
    await lockUser(tx, userId);
    const { count } = await tx.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    });
    return count;
  }

  /** Deletes rows expired for more than 7 days. Returns the number of deleted rows. */
  async deleteExpired(now: Date = new Date()): Promise<number> {
    const { count } = await this.prisma.refreshToken.deleteMany({
      where: { expiresAt: { lt: new Date(now.getTime() - EXPIRED_TOKEN_RETENTION_MS) } },
    });
    return count;
  }
}
