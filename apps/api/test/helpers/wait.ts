/**
 * Domain-event listeners run asynchronously after the HTTP response (spec 6.3), so a test that
 * reads their side effects (notifications, cleanup) polls instead of sleeping a fixed time.
 */

/** Polls `read` every 20 ms until `done(value)` is true (or `timeoutMs` passed) and returns the last value. */
export async function eventually<T>(
  read: () => Promise<T>,
  done: (value: T) => boolean,
  timeoutMs = 3000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (done(value) || Date.now() >= deadline) {
      return value;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/**
 * Quiet window used by "must NOT happen" assertions of asynchronous listeners (e.g. no second
 * notification). Keep it short: positive assertions use `eventually` / `waitForEvent` instead.
 */
export function settle(ms = 200): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
