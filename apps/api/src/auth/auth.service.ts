import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import {
  type AuthNotice,
  type AuthResponse,
  ErrorCode,
  type LoginInput,
  type RegisterInput,
} from '@taskflow/shared';
import { AppError } from '../common/errors/app-error';
import { AppConfig } from '../config/app-config';
import { DOMAIN_EVENTS } from '../events/domain-events';
import { DomainEvents } from '../events/domain-events.service';
import { PrismaService } from '../prisma/prisma.service';
import { toUserDto, USER_DTO_INCLUDE, type UserWithAccounts } from '../users/user.mapper';
import { AccessTokenService } from './access-token.service';
import type { GoogleProfile } from './google/google-profile';
import { PasswordService } from './password.service';
import { RefreshTokenService, type SessionMeta } from './refresh-token.service';

/** AuthResponse plus the raw refresh token that the controller puts into the cookie. */
export interface IssuedSession {
  body: AuthResponse;
  refreshToken: string;
}

/** Decision taken by `handleGoogleProfile` (spec 5.2, 11.2). */
export type GoogleLoginResult =
  | { ok: true; user: UserWithAccounts; created: boolean; notice: AuthNotice | null }
  | { ok: false; error: 'OAUTH_EMAIL_UNVERIFIED' | 'OAUTH_FAILED' };

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.name === 'PrismaClientKnownRequestError' &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

const invalidCredentials = () =>
  new AppError(ErrorCode.INVALID_CREDENTIALS, 'Invalid e-mail or password');

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    private readonly passwords: PasswordService,
    private readonly refreshTokens: RefreshTokenService,
    private readonly accessTokens: AccessTokenService,
    private readonly events: DomainEvents,
  ) {}

  /** US-AUTH-01. The e-mail is already trimmed + lowercased by `registerSchema`. */
  async register(input: RegisterInput, meta: SessionMeta): Promise<IssuedSession> {
    const taken = await this.prisma.user.findUnique({
      where: { email: input.email },
      select: { id: true },
    });
    if (taken) {
      throw new AppError(ErrorCode.EMAIL_TAKEN, 'E-mail is already registered');
    }
    const passwordHash = await this.passwords.hash(input.password);
    let user: UserWithAccounts;
    try {
      user = await this.prisma.user.create({
        data: {
          email: input.email,
          name: input.name,
          passwordHash,
          ...(input.locale ? { locale: input.locale } : {}),
        },
        include: USER_DTO_INCLUDE,
      });
    } catch (error) {
      // Two registrations with the same e-mail at the same time.
      if (isUniqueViolation(error)) {
        throw new AppError(ErrorCode.EMAIL_TAKEN, 'E-mail is already registered');
      }
      throw error;
    }
    this.emitUserRegistered(user, 'PASSWORD');
    return this.issueSession(user, meta);
  }

  /** US-AUTH-02: one error for wrong password, unknown e-mail and Google-only accounts. */
  async login(input: LoginInput, meta: SessionMeta): Promise<IssuedSession> {
    const user = await this.prisma.user.findUnique({
      where: { email: input.email },
      include: USER_DTO_INCLUDE,
    });
    // verify() runs a dummy scrypt when there is no hash, so timing does not leak existence.
    const valid = await this.passwords.verify(input.password, user?.passwordHash ?? null);
    if (!user || !valid) {
      throw invalidCredentials();
    }
    // The password is re-checked under the user lock: a Google link may have disabled it meanwhile.
    return this.issueSession(user, meta, { requirePassword: true });
  }

  /** US-DEMO-01: only with DEMO_MODE=true and a seeded DEMO_USER_EMAIL user. */
  async demoLogin(meta: SessionMeta): Promise<IssuedSession> {
    if (!this.config.features.demoMode) {
      throw AppError.notFound();
    }
    const user = await this.prisma.user.findUnique({
      where: { email: this.config.env.DEMO_USER_EMAIL },
      include: USER_DTO_INCLUDE,
    });
    if (!user) {
      throw AppError.notFound();
    }
    return this.issueSession(user, meta);
  }

  /** US-AUTH-03: rotation + reuse detection live in RefreshTokenService. */
  async refresh(rawToken: string | null, meta: SessionMeta): Promise<IssuedSession> {
    if (!rawToken) {
      throw new AppError(ErrorCode.REFRESH_TOKEN_INVALID, 'Refresh token is missing');
    }
    const rotated = await this.refreshTokens.rotate(rawToken, meta);
    return {
      body: {
        accessToken: await this.accessTokens.sign(rotated.user),
        user: toUserDto(rotated.user),
      },
      refreshToken: rotated.token,
    };
  }

  /**
   * US-AUTH-04: idempotent. Ends the whole refresh family of the cookie (Q19), so a token rotated
   * by a refresh running in parallel cannot outlive the logout.
   */
  async logout(rawToken: string | null): Promise<void> {
    if (rawToken) {
      await this.refreshTokens.revokeFamilyOf(rawToken);
    }
  }

  /** New refresh family + access token for a login (password, Google or demo). */
  async issueSession(
    user: UserWithAccounts,
    meta: SessionMeta,
    opts: { requirePassword?: boolean } = {},
  ): Promise<IssuedSession> {
    const { token } = await this.refreshTokens.issue(user.id, meta, opts);
    return {
      body: { accessToken: await this.accessTokens.sign(user), user: toUserDto(user) },
      refreshToken: token,
    };
  }

  /**
   * Google sign-in decision (spec 5.2, US-AUTH-05), independent of passport so it is unit-testable:
   * 1. `email_verified = false` -> OAUTH_EMAIL_UNVERIFIED, nothing created or linked.
   * 2. Google account already linked -> that user.
   * 3. Existing user with the same e-mail -> link. If the e-mail was never verified, in the same
   *    transaction: verify it, disable the password and revoke every refresh token
   *    (pre-account-takeover defence) -> notice PASSWORD_DISABLED.
   * 4. Otherwise create a Google-only user (`passwordHash = null`) and emit `user.registered`.
   */
  async handleGoogleProfile(profile: GoogleProfile): Promise<GoogleLoginResult> {
    if (!profile.emailVerified) {
      return { ok: false, error: 'OAUTH_EMAIL_UNVERIFIED' };
    }

    const linked = await this.prisma.oAuthAccount.findUnique({
      where: { provider_providerAccountId: { provider: 'GOOGLE', providerAccountId: profile.sub } },
      select: { user: { include: USER_DTO_INCLUDE } },
    });
    if (linked) {
      return { ok: true, user: linked.user, created: false, notice: null };
    }

    const existing = await this.prisma.user.findUnique({
      where: { email: profile.email },
      include: USER_DTO_INCLUDE,
    });
    try {
      if (existing) {
        return await this.linkGoogleAccount(existing, profile);
      }
      const user = await this.prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            email: profile.email,
            name: profile.name,
            passwordHash: null,
            avatarUrl: profile.avatarUrl,
            emailVerifiedAt: new Date(),
          },
          select: { id: true },
        });
        await tx.oAuthAccount.create({
          data: { userId: created.id, provider: 'GOOGLE', providerAccountId: profile.sub },
        });
        return tx.user.findUniqueOrThrow({ where: { id: created.id }, include: USER_DTO_INCLUDE });
      });
      this.emitUserRegistered(user, 'GOOGLE');
      return { ok: true, user, created: true, notice: null };
    } catch (error) {
      // Concurrent callback for the same account / e-mail, or a different Google account
      // already linked to this user (UNIQUE(user_id, provider)).
      if (isUniqueViolation(error)) {
        this.logger.warn({ event: 'google_link_conflict' });
        return { ok: false, error: 'OAUTH_FAILED' };
      }
      throw error;
    }
  }

  private async linkGoogleAccount(
    existing: UserWithAccounts,
    profile: GoogleProfile,
  ): Promise<GoogleLoginResult> {
    if (existing.oauthAccounts.some((account) => account.provider === 'GOOGLE')) {
      // The user already linked another Google account: never re-link silently.
      this.logger.warn({ event: 'google_link_conflict', userId: existing.id });
      return { ok: false, error: 'OAUTH_FAILED' };
    }
    const wasUnverified = existing.emailVerifiedAt === null;
    const now = new Date();
    const user = await this.prisma.$transaction(async (tx) => {
      await tx.oAuthAccount.create({
        data: { userId: existing.id, provider: 'GOOGLE', providerAccountId: profile.sub },
      });
      if (wasUnverified) {
        await tx.user.update({
          where: { id: existing.id },
          data: { emailVerifiedAt: now, passwordHash: null },
        });
        await this.refreshTokens.revokeAllForUser(existing.id, tx, now);
      }
      return tx.user.findUniqueOrThrow({ where: { id: existing.id }, include: USER_DTO_INCLUDE });
    });
    if (wasUnverified) {
      this.logger.log({ event: 'google_linked_password_disabled', userId: existing.id });
    }
    return { ok: true, user, created: false, notice: wasUnverified ? 'PASSWORD_DISABLED' : null };
  }

  /** Emitted after the user row is committed (notifications turn pending invitations into alerts). */
  private emitUserRegistered(user: UserWithAccounts, via: 'PASSWORD' | 'GOOGLE'): void {
    this.events.emit(DOMAIN_EVENTS.USER_REGISTERED, {
      eventId: randomUUID(),
      actorId: user.id,
      clientMutationId: null,
      workspaceId: null,
      boardId: null,
      occurredAt: new Date().toISOString(),
      user: { id: user.id, email: user.email, name: user.name },
      via,
    });
  }
}
