import { randomUUID } from 'node:crypto';
import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import {
  type ApiErrorBody,
  type ApiErrorDetail,
  ERROR_HTTP_STATUS,
  ErrorCode,
  HEADERS,
} from '@taskflow/shared';
import type { Response } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../errors/app-error';
import type { AppRequest } from '../http/request-context';

/** Codes logged at `warn` level because they may indicate an attack (spec 10.4). */
const SECURITY_CODES = new Set<ErrorCode>([
  ErrorCode.REFRESH_TOKEN_REUSED,
  ErrorCode.INVITATION_EMAIL_MISMATCH,
  ErrorCode.RATE_LIMITED,
]);

const STATUS_TO_CODE: Record<number, ErrorCode> = {
  400: ErrorCode.BAD_REQUEST,
  401: ErrorCode.UNAUTHORIZED,
  403: ErrorCode.FORBIDDEN,
  404: ErrorCode.NOT_FOUND,
  413: ErrorCode.FILE_TOO_LARGE,
  415: ErrorCode.UNSUPPORTED_FILE_TYPE,
  429: ErrorCode.RATE_LIMITED,
  502: ErrorCode.UPLOAD_FAILED,
  503: ErrorCode.SERVICE_UNAVAILABLE,
};

interface Normalized {
  code: ErrorCode;
  status: number;
  message: string;
  details: ApiErrorDetail[] | null;
}

interface PrismaKnownError {
  name: string;
  code: string;
  meta?: unknown;
}

/** Duck-typed so the filter does not depend on a specific generated client instance. */
function isPrismaKnownError(error: unknown): error is PrismaKnownError {
  return (
    error instanceof Error &&
    error.name === 'PrismaClientKnownRequestError' &&
    typeof (error as { code?: unknown }).code === 'string'
  );
}

export function zodIssuesToDetails(error: ZodError): ApiErrorDetail[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join('.'),
    message: issue.message,
  }));
}

function fromCode(
  code: ErrorCode,
  message: string,
  details: ApiErrorDetail[] | null = null,
): Normalized {
  return { code, status: ERROR_HTTP_STATUS[code], message, details };
}

/** Maps anything thrown inside a request to the standard error shape. Exported for unit tests. */
export function normalizeError(error: unknown): Normalized {
  if (error instanceof AppError) {
    return {
      code: error.code,
      status: error.status,
      message: error.message,
      details: error.details,
    };
  }
  if (error instanceof ZodError) {
    return fromCode(
      ErrorCode.VALIDATION_ERROR,
      'Request validation failed',
      zodIssuesToDetails(error),
    );
  }
  if (error instanceof ThrottlerException) {
    return fromCode(ErrorCode.RATE_LIMITED, 'Too many requests');
  }
  if (isPrismaKnownError(error)) {
    switch (error.code) {
      case 'P2002':
        return fromCode(ErrorCode.ID_ALREADY_EXISTS, 'A record with this id already exists');
      case 'P2025':
      case 'P2003':
        return fromCode(ErrorCode.NOT_FOUND, 'Resource not found');
      default:
        return fromCode(ErrorCode.INTERNAL_ERROR, 'Internal server error');
    }
  }
  if (error instanceof HttpException) {
    const status = error.getStatus();
    const code =
      STATUS_TO_CODE[status] ?? (status >= 500 ? ErrorCode.INTERNAL_ERROR : ErrorCode.BAD_REQUEST);
    const message = status >= 500 ? 'Internal server error' : error.message;
    return { code, status: ERROR_HTTP_STATUS[code], message, details: null };
  }
  // Errors raised by Express middleware (body-parser: malformed JSON, body too large).
  if (error instanceof Error && typeof (error as { status?: unknown }).status === 'number') {
    const status = (error as unknown as { status: number }).status;
    if (status === 413) {
      return fromCode(ErrorCode.BAD_REQUEST, 'Request body too large');
    }
    if (status >= 400 && status < 500) {
      return fromCode(ErrorCode.BAD_REQUEST, 'Malformed request');
    }
  }
  return fromCode(ErrorCode.INTERNAL_ERROR, 'Internal server error');
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionsFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') {
      // Socket errors are answered through acks by the gateway (spec 10.3).
      this.logger.error(exception instanceof Error ? exception.stack : String(exception));
      return;
    }
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<AppRequest>();
    const res = ctx.getResponse<Response>();
    const requestId = req.requestId ?? randomUUID();
    const normalized = normalizeError(exception);
    // Route pattern, never the concrete path: paths can carry secrets (e.g. invitation tokens).
    const route = (req.route as { path?: string } | undefined)?.path;
    const path = route ? `${req.baseUrl}${route}` : '(unmatched)';

    if (normalized.status >= 500) {
      this.logger.error(
        { requestId, code: normalized.code, method: req.method, path },
        exception instanceof Error ? exception.stack : String(exception),
      );
    } else if (SECURITY_CODES.has(normalized.code)) {
      this.logger.warn({
        requestId,
        code: normalized.code,
        method: req.method,
        path,
        ip: req.ip,
      });
    }

    if (res.headersSent) {
      return;
    }
    const body: ApiErrorBody = {
      error: {
        code: normalized.code,
        message: normalized.message,
        details: normalized.code === ErrorCode.VALIDATION_ERROR ? (normalized.details ?? []) : null,
        requestId,
      },
    };
    res.setHeader(HEADERS.requestId, requestId);
    res.status(normalized.status).json(body);
  }
}
