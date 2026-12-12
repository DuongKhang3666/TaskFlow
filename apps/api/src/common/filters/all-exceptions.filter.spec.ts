import {
  type ArgumentsHost,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  PayloadTooLargeException,
  UnauthorizedException,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { ErrorCode, registerSchema } from '@taskflow/shared';
import { AppError } from '../errors/app-error';
import { AllExceptionsFilter, normalizeError } from './all-exceptions.filter';

function prismaError(code: string): Error {
  const error = new Error(`prisma ${code}`);
  error.name = 'PrismaClientKnownRequestError';
  Object.assign(error, { code });
  return error;
}

function httpHost(requestId = 'req-1') {
  const res = {
    headersSent: false,
    statusCode: 200,
    body: undefined as unknown,
    headers: {} as Record<string, string>,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: unknown) {
      this.body = body;
      return this;
    },
    setHeader(name: string, value: string) {
      this.headers[name] = value;
    },
  };
  const req = { requestId, method: 'GET', path: '/x', ip: '127.0.0.1' };
  const host = {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
  } as unknown as ArgumentsHost;
  return { host, res };
}

describe('normalizeError', () => {
  it('maps a ZodError to 400 with dotted paths', () => {
    const result = registerSchema.safeParse({ name: '', email: 'bad', password: 'x' });
    expect(result.success).toBe(false);
    const normalized = normalizeError(result.error);
    expect(normalized.status).toBe(400);
    expect(normalized.code).toBe(ErrorCode.VALIDATION_ERROR);
    expect(normalized.details?.map((d) => d.path)).toEqual(
      expect.arrayContaining(['name', 'email', 'password']),
    );
  });

  it('keeps AppError code and status', () => {
    expect(normalizeError(new AppError(ErrorCode.POSITION_CONFLICT))).toMatchObject({
      code: 'POSITION_CONFLICT',
      status: 409,
    });
    expect(normalizeError(new AppError(ErrorCode.TARGET_NOT_MEMBER)).status).toBe(422);
  });

  it.each([
    ['P2002', 'ID_ALREADY_EXISTS', 409],
    ['P2025', 'NOT_FOUND', 404],
    ['P2003', 'NOT_FOUND', 404],
    ['P9999', 'INTERNAL_ERROR', 500],
  ])('maps Prisma %s to %s', (code, expected, status) => {
    expect(normalizeError(prismaError(code))).toMatchObject({ code: expected, status });
  });

  it.each([
    [new UnauthorizedException(), 'UNAUTHORIZED', 401],
    [new ForbiddenException(), 'FORBIDDEN', 403],
    [new NotFoundException('Cannot GET /nope'), 'NOT_FOUND', 404],
    [new BadRequestException(), 'BAD_REQUEST', 400],
    [new PayloadTooLargeException(), 'FILE_TOO_LARGE', 413],
    [new ThrottlerException(), 'RATE_LIMITED', 429],
  ])('maps Nest exception %#', (error, code, status) => {
    expect(normalizeError(error)).toMatchObject({ code, status });
  });

  it('maps body-parser errors to BAD_REQUEST', () => {
    const error = Object.assign(new SyntaxError('Unexpected token'), { status: 400 });
    expect(normalizeError(error)).toMatchObject({ code: 'BAD_REQUEST', status: 400 });
  });

  it('hides the message of unknown errors', () => {
    expect(normalizeError(new Error('db password is hunter2'))).toEqual({
      code: 'INTERNAL_ERROR',
      status: 500,
      message: 'Internal server error',
      details: null,
    });
  });
});

describe('AllExceptionsFilter', () => {
  const filter = new AllExceptionsFilter();
  beforeAll(() => {
    jest.spyOn(filter['logger'], 'error').mockImplementation(() => undefined);
    jest.spyOn(filter['logger'], 'warn').mockImplementation(() => undefined);
  });

  it('writes the standard error body with the request id', () => {
    const { host, res } = httpHost('abc');
    filter.catch(AppError.forbidden(), host);
    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual({
      error: { code: 'FORBIDDEN', message: expect.any(String), details: null, requestId: 'abc' },
    });
  });

  it('always sends details for validation errors', () => {
    const { host, res } = httpHost();
    filter.catch(AppError.validation([{ path: 'title', message: 'Required' }]), host);
    expect(res.statusCode).toBe(400);
    expect((res.body as { error: { details: unknown } }).error.details).toEqual([
      { path: 'title', message: 'Required' },
    ]);
  });

  it('never leaks internals on 500', () => {
    const { host, res } = httpHost();
    filter.catch(new TypeError('secret stack'), host);
    expect(res.statusCode).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('secret');
  });
});
