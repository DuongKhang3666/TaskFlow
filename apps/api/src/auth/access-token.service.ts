import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { AuthUser } from '../common/http/request-context';
import { AppConfig } from '../config/app-config';

const UNIT_SECONDS = { s: 1, m: 60, h: 3600, d: 86_400 } as const;

/** `15m` -> 900. The env schema already guarantees the `^\d+[smhd]$` shape. */
export function durationToSeconds(value: string): number {
  const match = /^(\d+)([smhd])$/.exec(value);
  if (!match) {
    throw new Error(`Invalid duration: ${value}`);
  }
  const amount = Number(match[1]);
  const unit = match[2] as keyof typeof UNIT_SECONDS;
  return amount * UNIT_SECONDS[unit];
}

/** Claims of the access token (spec 10.1 S2). */
export interface AccessTokenPayload {
  sub: string;
  email: string;
}

export function isAccessTokenPayload(value: unknown): value is AccessTokenPayload {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { sub, email } = value as Record<string, unknown>;
  return typeof sub === 'string' && sub.length > 0 && typeof email === 'string';
}

/**
 * Signs and verifies short-lived HS256 access tokens `{ sub, email }`. HTTP requests are verified
 * by JwtStrategy (global JwtAuthGuard); everything else (Socket.IO handshake) uses `verify()`.
 * Exported by AuthModule: import AuthModule and inject AccessTokenService.
 */
@Injectable()
export class AccessTokenService {
  private readonly expiresIn: number;

  constructor(
    private readonly jwt: JwtService,
    config: AppConfig,
  ) {
    this.expiresIn = durationToSeconds(config.env.JWT_ACCESS_TTL);
  }

  sign(user: AuthUser): Promise<string> {
    const payload: AccessTokenPayload = { sub: user.id, email: user.email };
    return this.jwt.signAsync(payload, { algorithm: 'HS256', expiresIn: this.expiresIn });
  }

  /**
   * Verification outside the HTTP guard (Socket.IO handshake, spec 9.1). Never throws:
   * - `{ ok: true, user: { id, email } }` for a valid token;
   * - `{ ok: false, reason: 'expired' }` -> answer `AUTH_TOKEN_EXPIRED` (client refreshes, retries);
   * - `{ ok: false, reason: 'invalid' }` (bad signature, other algorithm, malformed, wrong claims)
   *   -> answer `UNAUTHORIZED`.
   * Pass the raw token without the `Bearer ` prefix.
   */
  async verify(token: string): Promise<AccessTokenVerification> {
    try {
      const payload: unknown = await this.jwt.verifyAsync(token, { algorithms: ['HS256'] });
      return isAccessTokenPayload(payload)
        ? { ok: true, user: { id: payload.sub, email: payload.email } }
        : { ok: false, reason: 'invalid' };
    } catch (error) {
      const expired = error instanceof Error && error.name === 'TokenExpiredError';
      return { ok: false, reason: expired ? 'expired' : 'invalid' };
    }
  }
}

export type AccessTokenVerification =
  { ok: true; user: AuthUser } | { ok: false; reason: 'expired' | 'invalid' };
