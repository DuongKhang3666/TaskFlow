import { type ApiErrorBody, type ApiErrorDetail, ErrorCode, isErrorCode } from '@taskflow/shared';

/** Error thrown by the API client for every non-2xx response (spec 10.3). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly details: ApiErrorDetail[] | null = null,
    readonly requestId: string | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Builds an ApiError from a parsed body; falls back to a generic code for non-standard bodies. */
  static fromBody(status: number, body: unknown): ApiError {
    const error = (body as Partial<ApiErrorBody> | null)?.error;
    if (error && isErrorCode(error.code)) {
      return new ApiError(
        status,
        error.code,
        error.message,
        error.details ?? null,
        error.requestId ?? null,
      );
    }
    const code = status >= 500 ? ErrorCode.INTERNAL_ERROR : ErrorCode.BAD_REQUEST;
    return new ApiError(status, code, `HTTP ${status}`);
  }

  get isClientError(): boolean {
    return this.status >= 400 && this.status < 500;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}
