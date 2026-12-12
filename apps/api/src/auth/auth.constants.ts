import { GLOBAL_PREFIX } from '../app.setup';

/** Refresh token cookie (spec 5.1, 10.1 S3). */
export const REFRESH_COOKIE = 'tf_refresh';
/** Every `/auth/*` route, and nothing else, receives the refresh cookie. */
export const AUTH_COOKIE_PATH = `/${GLOBAL_PREFIX}/auth`;

/** OAuth `state` cookie (spec 5.2, 10.1 S5). */
export const OAUTH_STATE_COOKIE = 'tf_oauth_state';
export const OAUTH_STATE_COOKIE_PATH = `${AUTH_COOKIE_PATH}/google`;
export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
export const OAUTH_STATE_BYTES = 32;

/** Opaque refresh token: 32 random bytes, base64url (43 characters). */
export const REFRESH_TOKEN_BYTES = 32;
export const REFRESH_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** A token rotated less than this long ago answers REFRESH_TOKEN_ROTATED (spec 5.3). */
export const REFRESH_GRACE_MS = 10_000;

/** Cleanup removes rows whose `expiresAt` is older than this (spec 5.3). */
export const EXPIRED_TOKEN_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
export const TOKEN_CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;

export const DAY_MS = 24 * 60 * 60 * 1000;

/** Column limits of `refresh_tokens` (spec 7.2). */
export const USER_AGENT_MAX = 255;
export const IP_MAX = 45;
