import { safeNextPath } from './navigation';

/**
 * The API's OAuth redirect cannot carry `?next=`, so the page the user wanted is parked in
 * sessionStorage (a path only, never a token) while they are away at Google.
 */
const KEY = 'tf_oauth_next';

export function rememberNextPath(next: string | null): void {
  try {
    const safe = safeNextPath(next);
    if (safe) {
      sessionStorage.setItem(KEY, safe);
    } else {
      sessionStorage.removeItem(KEY);
    }
  } catch {
    // Storage unavailable: the user simply lands on the default page after sign-in.
  }
}

/** Reads and forgets the parked path. */
export function takeNextPath(): string | null {
  try {
    const value = safeNextPath(sessionStorage.getItem(KEY));
    sessionStorage.removeItem(KEY);
    return value;
  } catch {
    return null;
  }
}
