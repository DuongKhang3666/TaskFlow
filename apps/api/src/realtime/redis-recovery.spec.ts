import { EventEmitter } from 'node:events';
import type { Redis } from 'ioredis';
import { REDIS_RECOVERY, RedisRecovery } from './redis-recovery';

class FakeConnection extends EventEmitter {
  status: Redis['status'] = 'connecting';
  up(): void {
    this.status = 'ready';
    this.emit('ready');
  }
  down(): void {
    this.status = 'close';
    this.emit('close');
  }
}

describe('RedisRecovery', () => {
  const pub = new FakeConnection();
  const sub = new FakeConnection();
  const onRecovered = jest.fn();
  let recovery: RedisRecovery;

  beforeEach(() => {
    jest.useFakeTimers();
    onRecovered.mockReset();
    for (const connection of [pub, sub]) {
      connection.removeAllListeners();
      connection.status = 'connecting';
    }
    recovery = new RedisRecovery([pub, sub], onRecovered);
  });
  afterEach(() => jest.useRealTimers());

  const wait = (ms: number) => jest.advanceTimersByTime(ms);

  it('a normal boot is not a recovery', () => {
    pub.up();
    sub.up();
    wait(REDIS_RECOVERY.graceMs * 2);
    expect(onRecovered).not.toHaveBeenCalled();
  });

  it('fires once, after the grace period that starts when both connections are back', () => {
    pub.up();
    sub.up();
    pub.down();
    sub.down();
    pub.up();
    wait(REDIS_RECOVERY.graceMs * 2);
    expect(onRecovered).not.toHaveBeenCalled();
    sub.up();
    wait(REDIS_RECOVERY.graceMs - 1);
    expect(onRecovered).not.toHaveBeenCalled();
    wait(1);
    wait(REDIS_RECOVERY.graceMs * 2);
    expect(onRecovered).toHaveBeenCalledTimes(1);
  });

  it('a new outage during the grace period starts it again', () => {
    pub.down();
    pub.up();
    sub.up();
    wait(REDIS_RECOVERY.graceMs / 2);
    sub.down();
    wait(REDIS_RECOVERY.graceMs);
    expect(onRecovered).not.toHaveBeenCalled();
    sub.up();
    wait(REDIS_RECOVERY.graceMs);
    expect(onRecovered).toHaveBeenCalledTimes(1);
  });

  it('stop() cancels it', () => {
    pub.down();
    pub.up();
    sub.up();
    recovery.stop();
    expect(jest.getTimerCount()).toBe(0);
  });
});
