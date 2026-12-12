import { type ApiErrorBody, type ApiErrorDetail, ErrorCode, isErrorCode } from '@taskflow/shared';

/** Error thrown by the API client for every non-2xx response (spec 10.3). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly details: ApiErrorDetail[] | null = null,
    readonly requestId: string | null = null,
    /** Seconds from the `Retry-After` header (429 only). */
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Builds an ApiError from a parsed body; falls back to a generic code for non-standard bodies. */
  static fromBody(
    status: number,
    body: unknown,
    retryAfterSeconds: number | null = null,
  ): ApiError {
    const error = (body as Partial<ApiErrorBody> | null)?.error;
    if (error && isErrorCode(error.code)) {
      return new ApiError(
        status,
        error.code,
        error.message,
        error.details ?? null,
        error.requestId ?? null,
        retryAfterSeconds,
      );
    }
    const code = status >= 500 ? ErrorCode.INTERNAL_ERROR : ErrorCode.BAD_REQUEST;
    return new ApiError(status, code, `HTTP ${status}`, null, null, retryAfterSeconds);
  }

  get isClientError(): boolean {
    return this.status >= 400 && this.status < 500;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

/** The request never produced an HTTP response (offline, DNS, CORS, aborted by the network). */
export class NetworkError extends Error {
  constructor(options?: { cause?: unknown }) {
    super('Network request failed', options);
    this.name = 'NetworkError';
  }
}

export function isNetworkError(error: unknown): error is NetworkError {
  return error instanceof NetworkError;
}

/** Parses a `Retry-After` header given in seconds; HTTP-date values are ignored. */
export function parseRetryAfter(value: string | null): number | null {
  if (value === null) {
    return null;
  }
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds) : null;
}

export function isSessionEndedError(error: unknown): error is SessionEndedError {
  return error instanceof SessionEndedError;
}

/** The session ended (logout / expiry) while a refresh was in flight; its result was discarded. */
export class SessionEndedError extends Error {
  constructor() {
    super('Session ended during refresh');
    this.name = 'SessionEndedError';
  }
}
