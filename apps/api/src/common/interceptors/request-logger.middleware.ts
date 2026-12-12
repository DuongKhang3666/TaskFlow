import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import type { AppRequest } from '../http/request-context';

const logger = new Logger('HTTP');

/**
 * One line per request: requestId, method, route pattern (never the query string),
 * status, duration and user id (spec 10.4). Runs on `finish`, so guard rejections are logged too.
 */
export function requestLoggerMiddleware(req: Request, res: Response, next: NextFunction): void {
  const startedAt = process.hrtime.bigint();
  res.on('finish', () => {
    const appReq = req as AppRequest;
    const route = (req.route as { path?: string } | undefined)?.path;
    const path = route ? `${req.baseUrl}${route}` : req.path;
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    const entry = {
      requestId: appReq.requestId,
      method: req.method,
      path,
      statusCode: res.statusCode,
      durationMs: Math.round(durationMs * 10) / 10,
      userId: appReq.user?.id ?? null,
    };
    // One JSON object per line in production (ConsoleLogger json mode), a compact line in dev.
    logger.log(
      process.env.NODE_ENV === 'production'
        ? entry
        : `${entry.method} ${entry.path} ${entry.statusCode} ${entry.durationMs}ms user=${entry.userId ?? '-'} req=${entry.requestId}`,
    );
  });
  next();
}
