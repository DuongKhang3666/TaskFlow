import { type ApiErrorDetail, ERROR_HTTP_STATUS, ErrorCode } from '@taskflow/shared';

const DEFAULT_MESSAGES: Partial<Record<ErrorCode, string>> = {
  VALIDATION_ERROR: 'Request validation failed',
  BAD_REQUEST: 'Bad request',
  UNAUTHORIZED: 'Authentication required',
  FORBIDDEN: 'You do not have permission to perform this action',
  NOT_FOUND: 'Resource not found',
  RATE_LIMITED: 'Too many requests',
  INTERNAL_ERROR: 'Internal server error',
  SERVICE_UNAVAILABLE: 'Service unavailable',
  FEATURE_DISABLED: 'This feature is not configured on this server',
};

/**
 * The only error type services throw. The HTTP status comes from the shared `ERROR_HTTP_STATUS`
 * table; `AllExceptionsFilter` turns it into the standard error body (spec 10.3).
 *
 *   throw new AppError(ErrorCode.POSITION_CONFLICT, 'afterCardId is not in the target list');
 *   throw AppError.notFound();
 */
export class AppError extends Error {
  readonly status: number;

  constructor(
    readonly code: ErrorCode,
    message?: string,
    readonly details: ApiErrorDetail[] | null = null,
  ) {
    super(message ?? DEFAULT_MESSAGES[code] ?? code);
    this.name = 'AppError';
    this.status = ERROR_HTTP_STATUS[code];
  }

  static notFound(message?: string): AppError {
    return new AppError(ErrorCode.NOT_FOUND, message);
  }

  static forbidden(message?: string): AppError {
    return new AppError(ErrorCode.FORBIDDEN, message);
  }

  static unauthorized(message?: string): AppError {
    return new AppError(ErrorCode.UNAUTHORIZED, message);
  }

  static validation(details: ApiErrorDetail[], message?: string): AppError {
    return new AppError(ErrorCode.VALIDATION_ERROR, message, details);
  }
}
