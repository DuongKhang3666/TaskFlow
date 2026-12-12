import { randomBytes } from 'node:crypto';
import type { CookieOptions, Request, Response } from 'express';
import { AppConfig } from '../config/app-config';
import {
  AUTH_COOKIE_PATH,
  DAY_MS,
  OAUTH_STATE_BYTES,
  OAUTH_STATE_COOKIE,
  OAUTH_STATE_COOKIE_PATH,
  OAUTH_STATE_TTL_MS,
  REFRESH_COOKIE,
} from './auth.constants';

function baseOptions(config: AppConfig, path: string): CookieOptions {
  return { httpOnly: true, secure: config.env.COOKIE_SECURE, sameSite: 'lax', path };
}

/**
 * `tf_refresh`: HttpOnly, Secure when COOKIE_SECURE, SameSite=Lax, Path=/api/v1/auth,
 * Max-Age = REFRESH_TOKEN_TTL_DAYS * 86400 (spec 5.1). Express takes `maxAge` in ms.
 */
export function setRefreshCookie(res: Response, config: AppConfig, token: string): void {
  res.cookie(REFRESH_COOKIE, token, {
    ...baseOptions(config, AUTH_COOKIE_PATH),
    maxAge: config.env.REFRESH_TOKEN_TTL_DAYS * DAY_MS,
  });
}

export function clearRefreshCookie(res: Response, config: AppConfig): void {
  res.clearCookie(REFRESH_COOKIE, baseOptions(config, AUTH_COOKIE_PATH));
}

/** Raw refresh token from the cookie, or null when absent / not a string. */
export function readRefreshCookie(req: Request): string | null {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const value = cookies?.[REFRESH_COOKIE];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** Generates the OAuth `state` and stores it in `tf_oauth_state` for 10 minutes (spec 5.2). */
export function issueOAuthState(res: Response, config: AppConfig): string {
  const state = randomBytes(OAUTH_STATE_BYTES).toString('base64url');
  res.cookie(OAUTH_STATE_COOKIE, state, {
    ...baseOptions(config, OAUTH_STATE_COOKIE_PATH),
    maxAge: OAUTH_STATE_TTL_MS,
  });
  return state;
}

export function clearOAuthStateCookie(res: Response, config: AppConfig): void {
  res.clearCookie(OAUTH_STATE_COOKIE, baseOptions(config, OAUTH_STATE_COOKIE_PATH));
}
