import { Global, Logger, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import type { Redis } from 'ioredis';
import { AppConfig } from '../config/app-config';
import { BOARD_CACHE, BoardCache, CACHE_REDIS } from './board-cache';
import { CacheConsistencyInterceptor } from './cache-consistency.interceptor';
import { createRedisClient } from './redis-client';

/** Fails fast instead of queueing: without Redis the board is simply read from the database. */
function createCacheClient(config: AppConfig): Redis | null {
  const url = config.env.REDIS_URL;
  return url
    ? createRedisClient(url, 'cache', new Logger('Redis'), {
        enableOfflineQueue: false,
        maxRetriesPerRequest: 0,
        commandTimeout: BOARD_CACHE.commandTimeoutMs,
      })
    : null;
}

/** Optional cache of the board detail (spec 6.3, ADR-31): inactive unless `REDIS_URL` is set. */
@Global()
@Module({
  providers: [
    { provide: CACHE_REDIS, inject: [AppConfig], useFactory: createCacheClient },
    BoardCache,
    { provide: APP_INTERCEPTOR, useClass: CacheConsistencyInterceptor },
  ],
  exports: [BoardCache],
})
export class CacheModule {}
