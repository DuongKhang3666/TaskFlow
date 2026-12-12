import { LIMITS } from '@taskflow/shared';
import type { Profile } from 'passport-google-oauth20';

/** What TaskFlow keeps from a Google OpenID profile (input of `handleGoogleProfile`). */
export interface GoogleProfile {
  /** Google `sub`: stable account id. */
  sub: string;
  /** Lowercased, trimmed. */
  email: string;
  emailVerified: boolean;
  name: string;
  avatarUrl: string | null;
}

/** Returns null when Google did not give an id or an e-mail (scope not granted). */
export function normalizeGoogleProfile(profile: Profile): GoogleProfile | null {
  const email = (profile.emails?.[0]?.value ?? profile._json?.email ?? '').trim().toLowerCase();
  if (!profile.id || !email || email.length > LIMITS.email) {
    return null;
  }
  const verified: unknown = profile._json?.email_verified ?? profile.emails?.[0]?.verified;
  const rawName = (profile.displayName ?? '').trim() || email.split('@')[0] || email;
  return {
    sub: profile.id,
    email,
    // Only an explicit boolean `true` from Google counts as verified (spec 10.1 S5).
    emailVerified: verified === true,
    name: rawName.slice(0, LIMITS.userName),
    avatarUrl: profile.photos?.[0]?.value ?? null,
  };
}
