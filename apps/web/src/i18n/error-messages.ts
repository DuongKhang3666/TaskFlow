import { type ErrorCode, type OAuthErrorCode } from '@taskflow/shared';
import type { z } from 'zod';
import { isApiError, isNetworkError } from '../lib/api-error';
import type { TranslateFn } from './I18nProvider';
import type { MessageKey, MessageParams } from './messages';

/**
 * Maps API error codes, OAuth redirect codes and zod issue codes to translation keys
 * (spec 10.3 / 10.5). The server `message` is English for developers and is never shown.
 */

/** A message that is translated at render time, so it follows locale switches. */
export interface TranslatableMessage {
  key: MessageKey;
  params?: MessageParams;
}

export function translateMessage(t: TranslateFn, message: TranslatableMessage): string {
  return t(message.key, message.params);
}

/** Every `ErrorCode` must have a key: a missing entry is a TypeScript error. */
export const ERROR_MESSAGE_KEYS = {
  VALIDATION_ERROR: 'errors.VALIDATION_ERROR',
  BAD_REQUEST: 'errors.BAD_REQUEST',
  UNAUTHORIZED: 'errors.UNAUTHORIZED',
  INVALID_CREDENTIALS: 'errors.INVALID_CREDENTIALS',
  REFRESH_TOKEN_INVALID: 'errors.REFRESH_TOKEN_INVALID',
  REFRESH_TOKEN_ROTATED: 'errors.REFRESH_TOKEN_ROTATED',
  REFRESH_TOKEN_REUSED: 'errors.REFRESH_TOKEN_REUSED',
  FORBIDDEN: 'errors.FORBIDDEN',
  CANNOT_MODIFY_OWNER: 'errors.CANNOT_MODIFY_OWNER',
  INVITATION_EMAIL_MISMATCH: 'errors.INVITATION_EMAIL_MISMATCH',
  NOT_FOUND: 'errors.NOT_FOUND',
  EMAIL_TAKEN: 'errors.EMAIL_TAKEN',
  ALREADY_MEMBER: 'errors.ALREADY_MEMBER',
  INVITATION_PENDING_EXISTS: 'errors.INVITATION_PENDING_EXISTS',
  INVITATION_INVALID_STATE: 'errors.INVITATION_INVALID_STATE',
  OWNER_CANNOT_LEAVE: 'errors.OWNER_CANNOT_LEAVE',
  POSITION_CONFLICT: 'errors.POSITION_CONFLICT',
  ID_ALREADY_EXISTS: 'errors.ID_ALREADY_EXISTS',
  CHECKLIST_FULL: 'errors.CHECKLIST_FULL',
  FILE_TOO_LARGE: 'errors.FILE_TOO_LARGE',
  UNSUPPORTED_FILE_TYPE: 'errors.UNSUPPORTED_FILE_TYPE',
  ASSIGNEE_NOT_MEMBER: 'errors.ASSIGNEE_NOT_MEMBER',
  LABEL_BOARD_MISMATCH: 'errors.LABEL_BOARD_MISMATCH',
  LIST_BOARD_MISMATCH: 'errors.LIST_BOARD_MISMATCH',
  TARGET_NOT_MEMBER: 'errors.TARGET_NOT_MEMBER',
  RATE_LIMITED: 'errors.RATE_LIMITED',
  INTERNAL_ERROR: 'errors.INTERNAL_ERROR',
  UPLOAD_FAILED: 'errors.UPLOAD_FAILED',
  SERVICE_UNAVAILABLE: 'errors.SERVICE_UNAVAILABLE',
  FEATURE_DISABLED: 'errors.FEATURE_DISABLED',
} as const satisfies Record<ErrorCode, MessageKey>;

export const OAUTH_ERROR_MESSAGE_KEYS = {
  OAUTH_FAILED: 'errors.OAUTH_FAILED',
  OAUTH_EMAIL_UNVERIFIED: 'errors.OAUTH_EMAIL_UNVERIFIED',
  OAUTH_DISABLED: 'errors.OAUTH_DISABLED',
} as const satisfies Record<OAuthErrorCode, MessageKey>;

/** Message for an `?error=` value of an OAuth redirect; unknown values fall back to OAUTH_FAILED. */
export function oauthErrorMessage(code: string | null): TranslatableMessage | null {
  if (code === null || code === '') {
    return null;
  }
  const key =
    code in OAUTH_ERROR_MESSAGE_KEYS
      ? OAUTH_ERROR_MESSAGE_KEYS[code as OAuthErrorCode]
      : OAUTH_ERROR_MESSAGE_KEYS.OAUTH_FAILED;
  return { key };
}

/** Any thrown value -> user-facing message (API error code, offline, or unknown). */
export function apiErrorMessage(error: unknown): TranslatableMessage {
  if (isApiError(error)) {
    if (error.code === 'RATE_LIMITED' && error.retryAfterSeconds !== null) {
      return { key: 'errors.RATE_LIMITED_RETRY', params: { seconds: error.retryAfterSeconds } };
    }
    return { key: ERROR_MESSAGE_KEYS[error.code] };
  }
  if (isNetworkError(error)) {
    return { key: 'errors.NETWORK' };
  }
  return { key: 'errors.UNKNOWN' };
}

export function translateApiError(t: TranslateFn, error: unknown): string {
  return translateMessage(t, apiErrorMessage(error));
}

// --- zod issues -> validation.* ------------------------------------------------------------------

function isEmptyValue(value: unknown): boolean {
  return (
    value === undefined || value === null || (typeof value === 'string' && value.trim() === '')
  );
}

/** `value` is the submitted value of the field; an empty one always reads as "required". */
export function issueMessage(issue: z.core.$ZodIssue, value?: unknown): TranslatableMessage {
  switch (issue.code) {
    case 'invalid_type':
      return { key: 'validation.required' };
    case 'too_small':
      if (issue.origin === 'string' || issue.origin === 'array') {
        return Number(issue.minimum) <= 1
          ? { key: 'validation.required' }
          : { key: 'validation.tooShort', params: { min: Number(issue.minimum) } };
      }
      return { key: 'validation.tooSmall', params: { min: Number(issue.minimum) } };
    case 'too_big':
      if (issue.origin === 'string' || issue.origin === 'array') {
        return { key: 'validation.tooLong', params: { max: Number(issue.maximum) } };
      }
      return { key: 'validation.tooBig', params: { max: Number(issue.maximum) } };
    case 'invalid_format':
      if (isEmptyValue(value)) {
        return { key: 'validation.required' };
      }
      if (issue.format === 'email') {
        return { key: 'validation.email' };
      }
      if (issue.format === 'uuid') {
        return { key: 'validation.uuid' };
      }
      if (issue.format === 'regex' && issue.pattern?.includes('\\p{L}')) {
        return { key: 'validation.passwordLetter' };
      }
      if (issue.format === 'regex' && issue.pattern?.includes('\\d')) {
        return { key: 'validation.passwordDigit' };
      }
      return { key: 'validation.invalidFormat' };
    default:
      return { key: 'validation.invalid' };
  }
}

export function translateFieldError(
  t: TranslateFn,
  issue: z.core.$ZodIssue,
  value?: unknown,
): string {
  return translateMessage(t, issueMessage(issue, value));
}

// --- react-hook-form transport: `FieldError.message` carries `key` or `key|{"param":1}` ------------

const PARAMS_SEPARATOR = '|';

export function encodeMessage(message: TranslatableMessage): string {
  return message.params
    ? `${message.key}${PARAMS_SEPARATOR}${JSON.stringify(message.params)}`
    : message.key;
}

export function decodeMessage(encoded: string): TranslatableMessage | null {
  const cut = encoded.indexOf(PARAMS_SEPARATOR);
  const key = cut === -1 ? encoded : encoded.slice(0, cut);
  const rawParams = cut === -1 ? undefined : encoded.slice(cut + 1);
  if (!/^[A-Za-z]+(\.[A-Za-z_]+)+$/.test(key)) {
    return null;
  }
  try {
    const params = rawParams === undefined ? undefined : (JSON.parse(rawParams) as MessageParams);
    return { key: key as MessageKey, params };
  } catch {
    return null;
  }
}
