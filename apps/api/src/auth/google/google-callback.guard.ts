import { timingSafeEqual } from 'node:crypto';
import { type CanActivate, type ExecutionContext, Injectable, Logger } from '@nestjs/common';
import type { OAuthErrorCode } from '@taskflow/shared';
import type { Request, Response } from 'express';
import passport from 'passport';
import type { AppRequest } from '../../common/http/request-context';
import { AppConfig } from '../../config/app-config';
import { OAUTH_STATE_COOKIE } from '../auth.constants';
import { clearOAuthStateCookie } from '../auth.cookies';
import type { GoogleProfile } from './google-profile';
import { GOOGLE_STRATEGY } from './google.strategy';

export type GoogleAuthOutcome =
  | { ok: true; profile: GoogleProfile }
  | { ok: false; error: Extract<OAuthErrorCode, 'OAUTH_FAILED' | 'OAUTH_DISABLED'> };

export interface GoogleCallbackRequest extends AppRequest {
  googleAuth?: GoogleAuthOutcome;
}

function sameState(received: string, expected: string): boolean {
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Runs the passport code exchange with a custom callback (no session, no redirect). */
function authenticateWithGoogle(req: Request, res: Response): Promise<GoogleProfile | null> {
  return new Promise((resolve, reject) => {
    const middleware = passport.authenticate(
      GOOGLE_STRATEGY,
      { session: false },
      (error: unknown, profile: GoogleProfile | false | null) => {
        if (error) {
          reject(error instanceof Error ? error : new Error('Google authentication failed'));
        } else {
          resolve(profile || null);
        }
      },
    ) as (req: Request, res: Response, next: (error?: unknown) => void) => void;
    middleware(req, res, (error?: unknown) =>
      reject(error instanceof Error ? error : new Error('Google authentication failed')),
    );
  });
}

/**
 * Guard of `GET /auth/google/callback` (spec 5.2): always clears `tf_oauth_state`, checks that
 * the `state` query parameter equals the cookie, then lets passport exchange the code for the
 * profile. It never rejects the request: the outcome is stored on `req.googleAuth` and the
 * controller turns it into a redirect (`OAUTH_FAILED` on cancel, bad state or Google error).
 */
@Injectable()
export class GoogleCallbackGuard implements CanActivate {
  private readonly logger = new Logger(GoogleCallbackGuard.name);

  constructor(private readonly config: AppConfig) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const req = http.getRequest<GoogleCallbackRequest>();
    const res = http.getResponse<Response>();
    req.googleAuth = await this.resolve(req, res);
    return true;
  }

  private async resolve(req: GoogleCallbackRequest, res: Response): Promise<GoogleAuthOutcome> {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const expected = cookies?.[OAUTH_STATE_COOKIE];
    clearOAuthStateCookie(res, this.config);

    if (!this.config.features.googleOAuthEnabled) {
      return { ok: false, error: 'OAUTH_DISABLED' };
    }
    const { state, code, error } = req.query;
    if (
      error !== undefined ||
      typeof code !== 'string' ||
      typeof state !== 'string' ||
      typeof expected !== 'string' ||
      !sameState(state, expected)
    ) {
      return { ok: false, error: 'OAUTH_FAILED' };
    }
    try {
      const profile = await authenticateWithGoogle(req, res);
      return profile ? { ok: true, profile } : { ok: false, error: 'OAUTH_FAILED' };
    } catch (failure) {
      // Message only: passport errors never carry the authorization code or Google tokens.
      this.logger.warn({
        event: 'google_oauth_failed',
        reason: failure instanceof Error ? `${failure.name}: ${failure.message}` : 'unknown',
      });
      return { ok: false, error: 'OAUTH_FAILED' };
    }
  }
}
