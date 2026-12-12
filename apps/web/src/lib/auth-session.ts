import type { AuthResponse } from '@taskflow/shared';
import { broadcastAuth, onAuthBroadcast } from './auth-channel';

/**
 * In-memory session holder (ADR-03). The access token lives ONLY in this module-level variable:
 * never in localStorage / sessionStorage / cookies. `AuthProvider` subscribes to it, while
 * `api-client` and the socket read the token from it (it plays the role of the "token ref").
 */
export type SessionChangeSource = 'local' | 'remote';
export type SessionListener = (auth: AuthResponse | null, source: SessionChangeSource) => void;

/** Why the session ended without the user pressing "log out". */
export type SessionEndReason = 'REFRESH_TOKEN_INVALID' | 'REFRESH_TOKEN_REUSED' | 'REMOTE_LOGOUT';
export type SessionEndListener = (reason: SessionEndReason) => void;

let current: AuthResponse | null = null;
/**
 * Bumped whenever the session is ended (logout, expiry, logout in another tab). A refresh that
 * started before the bump must not resurrect the session when its response arrives late.
 */
let epoch = 0;
/** Bumped whenever ANOTHER tab hands us a session; lets a delayed refresh retry notice it. */
let remoteVersion = 0;
const listeners = new Set<SessionListener>();
const endListeners = new Set<SessionEndListener>();

export function getAccessToken(): string | null {
  return current?.accessToken ?? null;
}

export function getSession(): AuthResponse | null {
  return current;
}

export function getSessionEpoch(): number {
  return epoch;
}

export function getRemoteSessionVersion(): number {
  return remoteVersion;
}

export function subscribeSession(listener: SessionListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Subscribes to forced session endings (refresh token invalid/reused, logout in another tab). */
export function subscribeSessionEnd(listener: SessionEndListener): () => void {
  endListeners.add(listener);
  return () => {
    endListeners.delete(listener);
  };
}

function publish(auth: AuthResponse | null, source: SessionChangeSource): void {
  current = auth;
  listeners.forEach((listener) => listener(auth, source));
}

/** Stores a fresh session (login, register, refresh) and tells the other tabs. */
export function commitSession(auth: AuthResponse): void {
  publish(auth, 'local');
  broadcastAuth({ type: 'session', auth });
}

/** Replaces only the user (e.g. after `PATCH /users/me`); the access token is untouched. */
export function patchSessionUser(user: AuthResponse['user']): void {
  if (current) {
    const next = { accessToken: current.accessToken, user };
    publish(next, 'local');
    broadcastAuth({ type: 'session', auth: next });
  }
}

/** User pressed "log out": drop the session here and in every other tab. */
export function clearSession(): void {
  epoch += 1;
  publish(null, 'local');
  broadcastAuth({ type: 'logout' });
}

/**
 * The refresh token is gone (`REFRESH_TOKEN_INVALID` / `REFRESH_TOKEN_REUSED`): local logout.
 * Does nothing for a guest, so a failed boot refresh stays silent.
 */
export function expireSession(reason: Exclude<SessionEndReason, 'REMOTE_LOGOUT'>): void {
  if (!current) {
    return;
  }
  epoch += 1;
  publish(null, 'local');
  broadcastAuth({ type: 'logout' });
  endListeners.forEach((listener) => listener(reason));
}

/** Mirrors what other tabs announce on `BroadcastChannel('tf-auth')`. Returns the unsubscribe. */
export function startAuthSync(): () => void {
  return onAuthBroadcast((message) => {
    if (message.type === 'session') {
      remoteVersion += 1;
      publish(message.auth, 'remote');
    } else if (current) {
      epoch += 1;
      publish(null, 'remote');
      endListeners.forEach((listener) => listener('REMOTE_LOGOUT'));
    }
  });
}
