import { describe, expect, it } from 'vitest';
import { loginPath, safeNextPath } from './navigation';

describe('safeNextPath', () => {
  it('accepts same-origin paths only', () => {
    expect(safeNextPath('/w/1?x=2')).toBe('/w/1?x=2');
    expect(safeNextPath('//evil.com')).toBeNull();
    expect(safeNextPath('/\\evil.com')).toBeNull();
    expect(safeNextPath('https://evil.com')).toBeNull();
    expect(safeNextPath('/a\r\nb')).toBeNull();
    expect(safeNextPath(null)).toBeNull();
  });

  it.each(['/login', '/register', '/login?next=%2Fw', '/Register/', '/x/../login', '/%6Cogin'])(
    'treats the guest-only page %s as no target',
    (path) => expect(safeNextPath(path)).toBeNull(),
  );

  it('keeps pages that only start like a guest page', () => {
    expect(safeNextPath('/logins')).toBe('/logins');
  });
});

describe('loginPath', () => {
  it('keeps a useful next and drops auth pages', () => {
    expect(loginPath('/b/1')).toBe('/login?next=%2Fb%2F1');
    expect(loginPath('/login')).toBe('/login');
    expect(loginPath('/')).toBe('/login');
    expect(loginPath('/w')).toBe('/login');
    expect(loginPath('/w/1')).toBe('/login?next=%2Fw%2F1');
    expect(loginPath('//x')).toBe('/login');
  });
});
