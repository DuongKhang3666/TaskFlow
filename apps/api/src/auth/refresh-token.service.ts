import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ErrorCode } from '@taskflow/shared';
import { AppError } from '../common/errors/app-error';
import { AppConfig } from '../config/app-config';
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

type Db = PrismaService | PrismaTx;

export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function generateRefreshToken(): string {
  return randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
}

function truncate(value: string | null, max: number): string | null {
  return value === null ? null : value.slice(0, max);
}

const invalid = () =>
  new AppError(ErrorCode.REFRESH_TOKEN_INVALID, 'Refresh token is missing, expired or revoked');
const rotated = () =>
  new AppError(ErrorCode.REFRESH_TOKEN_ROTATED, 'Refresh token was just rotated; retry once');
const reused = () =>
  new AppError(ErrorCode.REFRESH_TOKEN_REUSED, 'Refresh token reuse detected; session revoked');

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

  /** Starts a new family (one login = one family) unless `familyId` is given. */
  async issue(
    userId: string,
    meta: SessionMeta,
    db: Db = this.prisma,
    familyId: string = randomUUID(),
    now: Date = new Date(),
  ): Promise<IssuedRefreshToken> {
    const token = generateRefreshToken();
    const expiresAt = this.expiresAt(now);
    await db.refreshToken.create({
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
    return { token, expiresAt, familyId };
  }

  /**
   * Exchanges a valid token for a new one of the same family (sliding expiry).
   * - unknown / malformed / expired -> REFRESH_TOKEN_INVALID
   * - revoked by logout or session revocation (no successor) -> REFRESH_TOKEN_INVALID
   * - rotated less than 10 s ago -> REFRESH_TOKEN_ROTATED (nothing revoked)
   * - rotated earlier -> whole family revoked, REFRESH_TOKEN_REUSED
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
        revokedAt: true,
        replacedById: true,
        user: { include: USER_DTO_INCLUDE },
      },
    });
    if (!existing || existing.expiresAt.getTime() <= now.getTime()) {
      throw invalid();
    }
    if (existing.revokedAt) {
      if (!existing.replacedById) {
        throw invalid();
      }
      if (existing.revokedAt.getTime() > now.getTime() - REFRESH_GRACE_MS) {
        throw rotated();
      }
      await this.revokeFamily(existing.familyId, now);
      this.logger.warn({
        event: 'refresh_token_reused',
        userId: existing.userId,
        familyId: existing.familyId,
      });
      throw reused();
    }

    const next = await this.prisma.$transaction(async (tx) => {
      // Conditional claim: of two concurrent rotations only one wins.
      const claimed = await tx.refreshToken.updateMany({
        where: { id: existing.id, revokedAt: null },
        data: { revokedAt: now },
      });
      if (claimed.count === 0) {
        return null;
      }
      const token = generateRefreshToken();
      const expiresAt = this.expiresAt(now);
      const created = await tx.refreshToken.create({
        data: {
          userId: existing.userId,
          familyId: existing.familyId,
          tokenHash: hashRefreshToken(token),
          expiresAt,
          userAgent: truncate(meta.userAgent, USER_AGENT_MAX),
          ip: truncate(meta.ip, IP_MAX),
        },
        select: { id: true },
      });
      await tx.refreshToken.update({
        where: { id: existing.id },
        data: { replacedById: created.id },
      });
      return { token, expiresAt };
    });
    if (!next) {
      // Lost the race against a parallel refresh with the same cookie (another tab).
      throw rotated();
    }
    return { ...next, familyId: existing.familyId, user: existing.user };
  }

  /** Logout: revokes this token only. Unknown or already revoked tokens are ignored. */
  async revoke(rawToken: string, now: Date = new Date()): Promise<void> {
    if (!REFRESH_TOKEN_PATTERN.test(rawToken)) {
      return;
    }
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: hashRefreshToken(rawToken), revokedAt: null },
      data: { revokedAt: now },
    });
  }

  async revokeFamily(familyId: string, now: Date = new Date()): Promise<number> {
    const { count } = await this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: now },
    });
    return count;
  }

  /** Ends every session of a user (e.g. when Google linking disables the password). */
  async revokeAllForUser(
    userId: string,
    db: Db = this.prisma,
    now: Date = new Date(),
  ): Promise<number> {
    const { count } = await db.refreshToken.updateMany({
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
