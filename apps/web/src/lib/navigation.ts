/**
 * Redirect targets (`?next=`) must be same-origin app paths: a value like `//evil.com` or
 * `https://evil.com` would turn the login page into an open redirect.
 */
export function safeNextPath(raw: string | null | undefined): string | null {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) {
    return null;
  }
  if ([...raw].some((char) => (char.codePointAt(0) ?? 0) < 0x20)) {
    return null; // control characters (CR/LF would enable header/URL tricks)
  }
  return raw;
}

/** `/login?next=<path>`, or plain `/login` when there is nothing worth returning to. */
export function loginPath(next?: string | null): string {
  const safe = safeNextPath(next);
  if (!safe || safe === '/' || safe.startsWith('/login') || safe.startsWith('/register')) {
    return '/login';
  }
  return `/login?next=${encodeURIComponent(safe)}`;
}

export const DEFAULT_AFTER_LOGIN_PATH = '/w';
