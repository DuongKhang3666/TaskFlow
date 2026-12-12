import { createHash, randomBytes } from 'node:crypto';

/** 32 random bytes, base64url (43 characters). Only a locator: accepting still needs the e-mail. */
export function generateInvitationToken(): string {
  return randomBytes(32).toString('base64url');
}

/** The database stores only the sha256 hex digest (64 characters) of the token. */
export function hashInvitationToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** `john.doe@example.com` -> `j***@example.com` (spec 8.2 `emailMasked`; hides the local part). */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at <= 0) {
    return '***';
  }
  return `${email.slice(0, 1)}***${email.slice(at)}`;
}

/** Trailing slashes in WEB_URL must not produce `//invite/...`. */
export function buildInviteUrl(webUrl: string, token: string): string {
  return `${webUrl.replace(/\/+$/, '')}/invite/${token}`;
}

export function emailsMatch(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}
