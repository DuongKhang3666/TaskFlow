import type { Profile } from 'passport-google-oauth20';
import { normalizeGoogleProfile } from './google-profile';

function profile(json: Record<string, unknown>, overrides: Partial<Profile> = {}): Profile {
  return {
    provider: 'google',
    id: String(json.sub ?? ''),
    displayName: String(json.name ?? ''),
    emails: json.email
      ? [{ value: String(json.email), verified: json.email_verified === true }]
      : undefined,
    photos: json.picture ? [{ value: String(json.picture) }] : undefined,
    profileUrl: '',
    _raw: JSON.stringify(json),
    _json: json as unknown as Profile['_json'],
    ...overrides,
  };
}

describe('normalizeGoogleProfile', () => {
  it('keeps sub, lowercased e-mail, verification flag, name and avatar', () => {
    expect(
      normalizeGoogleProfile(
        profile({
          sub: '123',
          email: ' An@Example.COM ',
          email_verified: true,
          name: 'An Nguyen',
          picture: 'https://lh3.googleusercontent.com/a/x',
        }),
      ),
    ).toEqual({
      sub: '123',
      email: 'an@example.com',
      emailVerified: true,
      name: 'An Nguyen',
      avatarUrl: 'https://lh3.googleusercontent.com/a/x',
    });
  });

  it('treats anything but an explicit true as unverified', () => {
    expect(
      normalizeGoogleProfile(profile({ sub: '1', email: 'a@b.co', email_verified: 'true' }))
        ?.emailVerified,
    ).toBe(false);
    expect(normalizeGoogleProfile(profile({ sub: '1', email: 'a@b.co' }))?.emailVerified).toBe(
      false,
    );
  });

  it('truncates the name to 50 characters and falls back to the e-mail local part', () => {
    const long = normalizeGoogleProfile(
      profile({ sub: '1', email: 'a@b.co', email_verified: true, name: 'x'.repeat(80) }),
    );
    expect(long?.name).toHaveLength(50);
    const unnamed = normalizeGoogleProfile(
      profile({ sub: '1', email: 'someone@b.co', email_verified: true }),
    );
    expect(unnamed?.name).toBe('someone');
  });

  it('returns null without an id or an e-mail', () => {
    expect(normalizeGoogleProfile(profile({ sub: '', email: 'a@b.co' }))).toBeNull();
    expect(normalizeGoogleProfile(profile({ sub: '1' }))).toBeNull();
  });
});
