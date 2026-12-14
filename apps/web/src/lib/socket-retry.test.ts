import { describe, expect, it } from 'vitest';
import { createSocketRetryGate } from './socket-retry';

describe('socket retry gate', () => {
  it('does not retry without a rejection', () => {
    expect(createSocketRetryGate().shouldRetry('a')).toBe(false);
  });

  it('ignores a publish that carries the rejected token (user patch, cross-tab same token)', () => {
    const gate = createSocketRetryGate();
    gate.reject('old');
    expect(gate.shouldRetry('old')).toBe(false);
    expect(gate.shouldRetry('old')).toBe(false);
    expect(gate.shouldRetry('new')).toBe(true); // the attempt was not spent
  });

  it('retries once for a different token, then stays quiet until reset', () => {
    const gate = createSocketRetryGate();
    gate.reject('old');
    expect(gate.shouldRetry('new')).toBe(true);
    expect(gate.shouldRetry('newer')).toBe(false);
    gate.reject('new'); // the retry was rejected too
    expect(gate.shouldRetry('newest')).toBe(false);
    gate.reset();
    gate.reject('x');
    expect(gate.shouldRetry('y')).toBe(true);
  });

  it('never retries on logout (null token), and retries after a rejection that carried no token', () => {
    const gate = createSocketRetryGate();
    gate.reject('old');
    expect(gate.shouldRetry(null)).toBe(false);
    const noToken = createSocketRetryGate();
    noToken.reject(null);
    expect(noToken.shouldRetry('fresh')).toBe(true);
  });
});
