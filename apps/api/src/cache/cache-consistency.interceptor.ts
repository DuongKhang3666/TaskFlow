import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import type { Request } from 'express';
import { mergeMap, type Observable } from 'rxjs';
import { BoardCache } from './board-cache';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Read-your-writes for the board cache: the response of a mutation leaves only after Redis
 * confirmed the version increments of its domain events (normally ~1 ms, at most
 * `BOARD_CACHE.commandTimeoutMs`). Does nothing without `REDIS_URL`.
 */
@Injectable()
export class CacheConsistencyInterceptor implements NestInterceptor {
  constructor(private readonly cache: BoardCache) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (!this.cache.enabled || context.getType() !== 'http') {
      return next.handle();
    }
    if (SAFE_METHODS.has(context.switchToHttp().getRequest<Request>().method)) {
      return next.handle();
    }
    return next.handle().pipe(
      mergeMap(async (body: unknown) => {
        await this.cache.settled();
        return body;
      }),
    );
  }
}
