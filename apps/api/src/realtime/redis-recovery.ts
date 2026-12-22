import type { Redis } from 'ioredis';

export const REDIS_RECOVERY = {
  /**
   * Every instance notices the recovery at its own time: up to 5 s of retry delay plus 2 s of
   * connect timeout (redis-client.ts). Acting earlier would let a client refetch while another
   * instance still cannot publish.
   */
  graceMs: 8_000,
};

type Connection = Pick<Redis, 'status'> & {
  on(event: 'close' | 'ready', listener: () => void): unknown;
};

/**
 * Calls `onRecovered` once per outage, `graceMs` after all connections are back. A failed first
 * connection counts as an outage too: sockets were already served without the other instances.
 */
export class RedisRecovery {
  private interrupted = false;
  private timer: NodeJS.Timeout | undefined;

  constructor(connections: readonly Connection[], onRecovered: () => void) {
    for (const connection of connections) {
      connection.on('close', () => {
        this.interrupted = true;
        clearTimeout(this.timer);
      });
      connection.on('ready', () => {
        if (this.interrupted && connections.every(({ status }) => status === 'ready')) {
          this.interrupted = false;
          this.timer = setTimeout(onRecovered, REDIS_RECOVERY.graceMs);
          this.timer.unref();
        }
      });
    }
  }

  stop(): void {
    clearTimeout(this.timer);
  }
}
