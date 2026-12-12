/** Error codes and their default HTTP status (spec 10.3). */
export const ErrorCode = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  BAD_REQUEST: 'BAD_REQUEST',
  UNAUTHORIZED: 'UNAUTHORIZED',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  REFRESH_TOKEN_INVALID: 'REFRESH_TOKEN_INVALID',
  REFRESH_TOKEN_ROTATED: 'REFRESH_TOKEN_ROTATED',
  REFRESH_TOKEN_REUSED: 'REFRESH_TOKEN_REUSED',
  FORBIDDEN: 'FORBIDDEN',
  CANNOT_MODIFY_OWNER: 'CANNOT_MODIFY_OWNER',
  INVITATION_EMAIL_MISMATCH: 'INVITATION_EMAIL_MISMATCH',
  NOT_FOUND: 'NOT_FOUND',
  EMAIL_TAKEN: 'EMAIL_TAKEN',
  ALREADY_MEMBER: 'ALREADY_MEMBER',
  INVITATION_PENDING_EXISTS: 'INVITATION_PENDING_EXISTS',
  INVITATION_INVALID_STATE: 'INVITATION_INVALID_STATE',
  OWNER_CANNOT_LEAVE: 'OWNER_CANNOT_LEAVE',
  POSITION_CONFLICT: 'POSITION_CONFLICT',
  ID_ALREADY_EXISTS: 'ID_ALREADY_EXISTS',
  FILE_TOO_LARGE: 'FILE_TOO_LARGE',
  UNSUPPORTED_FILE_TYPE: 'UNSUPPORTED_FILE_TYPE',
  ASSIGNEE_NOT_MEMBER: 'ASSIGNEE_NOT_MEMBER',
  LABEL_BOARD_MISMATCH: 'LABEL_BOARD_MISMATCH',
  LIST_BOARD_MISMATCH: 'LIST_BOARD_MISMATCH',
  TARGET_NOT_MEMBER: 'TARGET_NOT_MEMBER',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  UPLOAD_FAILED: 'UPLOAD_FAILED',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
  FEATURE_DISABLED: 'FEATURE_DISABLED',
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export const ERROR_HTTP_STATUS: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  INVALID_CREDENTIALS: 401,
  REFRESH_TOKEN_INVALID: 401,
  REFRESH_TOKEN_ROTATED: 401,
  REFRESH_TOKEN_REUSED: 401,
  FORBIDDEN: 403,
  CANNOT_MODIFY_OWNER: 403,
  INVITATION_EMAIL_MISMATCH: 403,
  NOT_FOUND: 404,
  EMAIL_TAKEN: 409,
  ALREADY_MEMBER: 409,
  INVITATION_PENDING_EXISTS: 409,
  INVITATION_INVALID_STATE: 409,
  OWNER_CANNOT_LEAVE: 409,
  POSITION_CONFLICT: 409,
  ID_ALREADY_EXISTS: 409,
  FILE_TOO_LARGE: 413,
  UNSUPPORTED_FILE_TYPE: 415,
  ASSIGNEE_NOT_MEMBER: 422,
  LABEL_BOARD_MISMATCH: 422,
  LIST_BOARD_MISMATCH: 422,
  TARGET_NOT_MEMBER: 422,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  UPLOAD_FAILED: 502,
  SERVICE_UNAVAILABLE: 503,
  FEATURE_DISABLED: 503,
};

export const ERROR_CODES = Object.values(ErrorCode);

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && value in ERROR_HTTP_STATUS;
}

/** Codes used only on OAuth redirect URLs (`/login?error=...`), never in JSON bodies. */
export const OAUTH_ERROR_CODES = [
  'OAUTH_FAILED',
  'OAUTH_EMAIL_UNVERIFIED',
  'OAUTH_DISABLED',
] as const;
export type OAuthErrorCode = (typeof OAUTH_ERROR_CODES)[number];

/** One-time notices on `/auth/callback?notice=...`. */
export const AUTH_NOTICES = ['PASSWORD_DISABLED'] as const;
export type AuthNotice = (typeof AUTH_NOTICES)[number];

/** Codes used only by the socket handshake (`connect_error.data.code`). */
export const SOCKET_AUTH_ERROR_CODES = ['AUTH_TOKEN_EXPIRED', 'UNAUTHORIZED'] as const;
export type SocketAuthErrorCode = (typeof SOCKET_AUTH_ERROR_CODES)[number];

export interface ApiErrorDetail {
  /** Dot-joined path of the invalid field, e.g. `email` or `labels.0`. */
  path: string;
  message: string;
}

/** Body of every non-2xx JSON response (except `GET /health`, spec 8.8). */
export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    /** Only for VALIDATION_ERROR; `null` otherwise. */
    details: ApiErrorDetail[] | null;
    requestId: string;
  };
}
