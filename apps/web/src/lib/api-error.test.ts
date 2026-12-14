import { ErrorCode } from '@taskflow/shared';
import { describe, expect, it } from 'vitest';
import { ApiError, isApiError, parseRetryAfter } from './api-error';

describe('ApiError.fromBody', () => {
  it('parses the standard error envelope', () => {
    const error = ApiError.fromBody(
      422,
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid',
          details: [{ path: 'email', message: 'bad' }],
          requestId: 'req-1',
        },
      },
      null,
    );
    expect(isApiError(error)).toBe(true);
    expect(error.status).toBe(422);
    expect(error.code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(error.details).toEqual([{ path: 'email', message: 'bad' }]);
    expect(error.requestId).toBe('req-1');
    expect(error.isClientError).toBe(true);
  });

  it('falls back to a generic code for non-standard bodies', () => {
    expect(ApiError.fromBody(502, '<html>').code).toBe(ErrorCode.INTERNAL_ERROR);
    expect(ApiError.fromBody(400, undefined).code).toBe(ErrorCode.BAD_REQUEST);
    expect(ApiError.fromBody(500, { error: { code: 'NOPE', message: 'x' } }).code).toBe(
      ErrorCode.INTERNAL_ERROR,
    );
  });

  it('keeps retryAfterSeconds', () => {
    const error = ApiError.fromBody(
      429,
      { error: { code: 'RATE_LIMITED', message: 'slow down' } },
      12,
    );
    expect(error.retryAfterSeconds).toBe(12);
  });
});

describe('parseRetryAfter', () => {
  it('accepts seconds and rejects dates or garbage', () => {
    expect(parseRetryAfter('7')).toBe(7);
    expect(parseRetryAfter('1.2')).toBe(2);
    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter('Wed, 21 Oct 2026 07:28:00 GMT')).toBeNull();
    expect(parseRetryAfter('-3')).toBeNull();
  });
});
