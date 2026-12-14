/**
 * State machine behind "an `UNAUTHORIZED` socket handshake earns ONE more attempt once a DIFFERENT
 * access token is published". Publishing the same token again (`patchSessionUser`, a cross-tab
 * publish of the same session) must not spend that attempt.
 */
export interface SocketRetryGate {
  /** The handshake was rejected while `token` was the current access token. */
  reject: (token: string | null) => void;
  /** A session with `token` was published: true when the socket should reconnect now (once). */
  shouldRetry: (token: string | null) => boolean;
  /** The socket connected: arm the gate again. */
  reset: () => void;
}

export function createSocketRetryGate(): SocketRetryGate {
  let state: 'none' | 'rejected' | 'retried' = 'none';
  let rejectedToken: string | null = null;
  return {
    reject(token) {
      if (state === 'retried') {
        return; // the one retry is spent; only a successful connect re-arms it
      }
      state = 'rejected';
      rejectedToken = token;
    },
    shouldRetry(token) {
      if (state !== 'rejected' || token === null || token === rejectedToken) {
        return false;
      }
      state = 'retried';
      return true;
    },
    reset() {
      state = 'none';
      rejectedToken = null;
    },
  };
}
