export const DEFAULT_AFTER_LOGIN_PATH = '/w';

/** `/login` and `/register` only show to guests; the router matches paths case-insensitively. */
function isGuestOnlyPath(path: string): boolean {
  try {
    const { pathname } = new URL(path, 'http://app.invalid');
    return /^\/(login|register)\/*$/i.test(decodeURIComponent(pathname));
  } catch {
    return true; // malformed: not worth returning to
  }
}

/**
 * Where to go after signing in, or `null` for "no target". Redirect targets (`?next=`) must be
 * same-origin app paths: a value like `//evil.com` or `https://evil.com` would turn the login page
 * into an open redirect. Guest-only pages are no target either: a signed-in user is sent away from
 * them, so returning there would loop.
 */
export function safeNextPath(raw: string | null | undefined): string | null {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) {
    return null;
  }
  if ([...raw].some((char) => (char.codePointAt(0) ?? 0) < 0x20)) {
    return null; // control characters (CR/LF would enable header/URL tricks)
  }
  return isGuestOnlyPath(raw) ? null : raw;
}

/** `/login?next=<path>`, or plain `/login` when there is nothing worth returning to. */
export function loginPath(next?: string | null): string {
  const safe = safeNextPath(next);
  // `/` and `/w` are where a plain sign-in ends anyway; as a target they would keep the demo login
  // from opening the demo workspace.
  if (!safe || safe === '/' || safe === DEFAULT_AFTER_LOGIN_PATH) {
    return '/login';
  }
  return `/login?next=${encodeURIComponent(safe)}`;
}
