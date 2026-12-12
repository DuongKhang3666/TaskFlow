import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { HEADERS } from '@taskflow/shared';
import { z } from 'zod';
import type { AppRequest } from '../http/request-context';

const uuid = z.uuid();

/**
 * Reuses a valid incoming `X-Request-Id` or creates one, and echoes it on the response (spec 10.4).
 * Implemented as Express middleware rather than an interceptor so it also covers requests
 * rejected by guards, which run before interceptors.
 */
export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header(HEADERS.requestId);
  const requestId = incoming && uuid.safeParse(incoming).success ? incoming : randomUUID();
  (req as AppRequest).requestId = requestId;
  res.setHeader(HEADERS.requestId, requestId);
  next();
}
