import {
  buildInviteUrl,
  emailsMatch,
  generateInvitationToken,
  hashInvitationToken,
  maskEmail,
} from './invitation-token';

describe('generateInvitationToken', () => {
  it('is 32 random bytes in base64url (43 url-safe characters)', () => {
    const token = generateInvitationToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
  });

  it('never repeats', () => {
    const tokens = new Set(Array.from({ length: 200 }, generateInvitationToken));
    expect(tokens.size).toBe(200);
  });
});

describe('hashInvitationToken', () => {
  it('is the sha256 hex digest (64 chars), deterministic', () => {
    expect(hashInvitationToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(hashInvitationToken('abc')).toBe(hashInvitationToken('abc'));
    expect(hashInvitationToken('abd')).not.toBe(hashInvitationToken('abc'));
  });
});

describe('maskEmail', () => {
  it.each([
    ['john.doe@example.com', 'j***@example.com'],
    ['a@x.co', 'a***@x.co'],
    ['weird@sub.domain.example', 'w***@sub.domain.example'],
    ['x@y@z.com', 'x***@z.com'],
  ])('%s -> %s', (email, masked) => {
    expect(maskEmail(email)).toBe(masked);
  });

  it('never reveals the local part beyond its first character', () => {
    expect(maskEmail('secretname@example.com')).not.toContain('ecret');
  });

  it('masks everything when there is no usable local part', () => {
    expect(maskEmail('@example.com')).toBe('***');
    expect(maskEmail('nonsense')).toBe('***');
  });
});

describe('buildInviteUrl', () => {
  it('builds ${WEB_URL}/invite/<token>', () => {
    expect(buildInviteUrl('http://localhost:5173', 'tok')).toBe('http://localhost:5173/invite/tok');
  });

  it('collapses trailing slashes of WEB_URL', () => {
    expect(buildInviteUrl('https://app.example.com//', 'tok')).toBe(
      'https://app.example.com/invite/tok',
    );
  });
});

describe('emailsMatch', () => {
  it('ignores case and surrounding whitespace', () => {
    expect(emailsMatch('Bob@X.co', ' bob@x.CO ')).toBe(true);
  });

  it('is false for different addresses', () => {
    expect(emailsMatch('bob@x.co', 'bob@y.co')).toBe(false);
    expect(emailsMatch('bob@x.co', 'bobby@x.co')).toBe(false);
  });
});
