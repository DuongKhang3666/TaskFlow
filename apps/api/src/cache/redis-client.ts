import type { Logger } from '@nestjs/common';
import { Redis, type RedisOptions } from 'ioredis';

/** Reconnect delay: 200 ms, 400 ms, ... at most 5 s, for as long as the process lives. */
function retryDelay(times: number): number {
  return Math.min(times * 200, 5_000);
}

/** What went wrong, without the URL (it may hold a password): `ECONNREFUSED`, `WRONGPASS`... */
export function redisErrorCode(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'UNKNOWN';
  }
  const { code } = error as Error & { code?: unknown };
  return typeof code === 'string' ? code : (error.message.split(/\s/)[0] ?? error.name);
}

/**
 * One connection to the optional Redis (`REDIS_URL`, ADR-30). It connects in the background, so
 * it never blocks nor fails the boot, and reconnects forever. An outage is logged once, and so is
 * the recovery. The URL is never logged.
 */
export function createRedisClient(
  url: string,
  name: string,
  logger: Pick<Logger, 'log' | 'warn'>,
  options: RedisOptions,
): Redis {
  const client = new Redis(url, {
    connectionName: `taskflow-${name}`,
    connectTimeout: 2_000,
    retryStrategy: retryDelay,
    maintNotifications: 'disabled',
    ...options,
  });
  let down = false;
  client.on('error', (error: Error) => {
    if (!down) {
      down = true;
      logger.warn(`Redis (${name}) unavailable code=${redisErrorCode(error)}, going on without it`);
    }
  });
  client.on('ready', () => {
    logger.log(`Redis (${name}) ${down ? 'available again' : 'connected'}`);
    down = false;
  });
  return client;
}
