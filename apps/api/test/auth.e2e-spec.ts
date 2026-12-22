import { JwtService } from '@nestjs/jwt';
import { authResponseSchema, ErrorCode, userDtoSchema } from '@taskflow/shared';
import request from 'supertest';
import { hashRefreshToken } from '../src/auth/refresh-token.service';
import { TEST_JWT_SECRET, TEST_ORIGIN, TEST_PASSWORD } from './constants';
import {
  createTestApp,
  createUser,
  expectError,
  loginAs,
  refreshCookieHeader,
  refreshSetCookie,
  registerAndLogin,
  resetDb,
  type TestApp,
  uniqueEmail,
} from './helpers';

const DAY_SECONDS = 24 * 60 * 60;
const FOREIGN_ORIGIN = 'https://evil.example';

describe('auth and users (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());
  beforeEach(() => resetDb(t.prisma));

  /** Moves a refresh token's `revokedAt` into the past, as if the 10 s grace had elapsed. */
  async function ageRevocation(rawToken: string, secondsAgo = 60): Promise<void> {
    const { count } = await t.prisma.refreshToken.updateMany({
      where: { tokenHash: hashRefreshToken(rawToken), revokedAt: { not: null } },
      data: { revokedAt: new Date(Date.now() - secondsAgo * 1000) },
    });
    expect(count).toBe(1);
  }

  describe('POST /auth/register (US-AUTH-01)', () => {
    it('creates the user, answers 201 with AuthResponse and sets the refresh cookie', async () => {
      const res = await t
        .post('/auth/register', {
          name: '  Nguyen Van A ',
          email: '  New.User@Example.TEST ',
          password: TEST_PASSWORD,
          locale: 'en',
        })
        .expect(201);

      const body = authResponseSchema.parse(res.body);
      expect(body.accessToken.split('.')).toHaveLength(3);
      expect(body.user).toMatchObject({
        email: 'new.user@example.test',
        name: 'Nguyen Van A',
        locale: 'en',
        hasPassword: true,
        googleLinked: false,
        emailNotifications: true,
        avatarUrl: null,
      });
      expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|scrypt/);

      const stored = await t.prisma.user.findUniqueOrThrow({ where: { id: body.user.id } });
      expect(stored.email).toBe('new.user@example.test');
      expect(stored.passwordHash).toMatch(/^scrypt\$/);
      expect(stored.passwordHash).not.toContain(TEST_PASSWORD);
    });

    it('sets tf_refresh as HttpOnly, SameSite=Lax, Path=/api/v1/auth, Max-Age 7 days, no Secure', async () => {
      const res = await t
        .post('/auth/register', {
          name: 'Cookie',
          email: uniqueEmail(),
          password: TEST_PASSWORD,
        })
        .expect(201);
      const cookie = refreshSetCookie(res);
      expect(cookie).toBeDefined();
      expect(cookie?.value).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(cookie?.attributes).toMatchObject({
        httponly: true,
        samesite: 'Lax',
        path: '/api/v1/auth',
        'max-age': String(7 * DAY_SECONDS),
      });
      expect(cookie?.attributes.secure).toBeUndefined();
    });

    it('stores only the sha256 hash of the refresh token', async () => {
      const session = await registerAndLogin(t);
      const rows = await t.prisma.refreshToken.findMany();
      expect(rows).toHaveLength(1);
      expect(rows[0]?.tokenHash).toBe(hashRefreshToken(session.refreshToken));
      expect(rows[0]?.tokenHash).not.toBe(session.refreshToken);
    });

    it('adds Secure to the cookie when COOKIE_SECURE=true', async () => {
      const secure = await createTestApp({ env: { COOKIE_SECURE: 'true' } });
      try {
        const res = await secure
          .post('/auth/register', {
            name: 'Secure',
            email: uniqueEmail(),
            password: TEST_PASSWORD,
          })
          .expect(201);
        expect(refreshSetCookie(res)?.attributes.secure).toBe(true);
      } finally {
        await secure.close();
      }
    });

    it('answers 409 EMAIL_TAKEN for a duplicate e-mail, whatever the case', async () => {
      await registerAndLogin(t, { email: 'dup@example.test' });
      const res = await t
        .post('/auth/register', {
          name: 'Other',
          email: 'DUP@Example.Test',
          password: TEST_PASSWORD,
        })
        .expect(409);
      expectError(res, 409, ErrorCode.EMAIL_TAKEN);
      expect(refreshSetCookie(res)).toBeUndefined();
      expect(await t.prisma.user.count()).toBe(1);
    });

    it('creates exactly one user when the same e-mail registers twice at once', async () => {
      const body = { name: 'Race', email: 'race@example.test', password: TEST_PASSWORD };
      const results = await Promise.all([
        t.post('/auth/register', body),
        t.post('/auth/register', body),
      ]);
      expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
      const failed = results.find((res) => res.status === 409);
      expect(failed).toBeDefined();
      if (failed) {
        expectError(failed, 409, ErrorCode.EMAIL_TAKEN);
      }
      expect(await t.prisma.user.count()).toBe(1);
    });

    it.each([
      ['missing name', { email: 'a@example.test', password: TEST_PASSWORD }, 'name'],
      ['empty name', { name: '  ', email: 'a@example.test', password: TEST_PASSWORD }, 'name'],
      [
        'name over 50 characters',
        { name: 'x'.repeat(51), email: 'a@example.test', password: TEST_PASSWORD },
        'name',
      ],
      ['malformed e-mail', { name: 'A', email: 'not-an-email', password: TEST_PASSWORD }, 'email'],
      ['short password', { name: 'A', email: 'a@example.test', password: 'a1' }, 'password'],
      [
        'password without a digit',
        { name: 'A', email: 'a@example.test', password: 'onlyletters' },
        'password',
      ],
      [
        'password without a letter',
        { name: 'A', email: 'a@example.test', password: '12345678' },
        'password',
      ],
      [
        'unsupported locale',
        { name: 'A', email: 'a@example.test', password: TEST_PASSWORD, locale: 'fr' },
        'locale',
      ],
    ])('answers 400 VALIDATION_ERROR with details for %s', async (_label, payload, path) => {
      const res = await t.post('/auth/register', payload).expect(400);
      const body = expectError(res, 400, ErrorCode.VALIDATION_ERROR);
      expect(body.error.details?.map((detail) => detail.path)).toContain(path);
      expect(await t.prisma.user.count()).toBe(0);
    });

    it('answers 400 BAD_REQUEST for malformed JSON', async () => {
      const res = await request(t.server)
        .post('/api/v1/auth/register')
        .set('Origin', TEST_ORIGIN)
        .set('Content-Type', 'application/json')
        .send('{"name": ');
      expectError(res, 400, ErrorCode.BAD_REQUEST);
    });
  });

  describe('POST /auth/login (US-AUTH-02)', () => {
    it('answers 200 with AuthResponse and starts a new refresh family', async () => {
      const user = await createUser(t.prisma, { name: 'Login' });
      const first = await loginAs(t, user);
      const second = await loginAs(t, user);

      expect(first.user).toMatchObject({ id: user.id, email: user.email, name: 'Login' });
      expect(first.refreshToken).not.toBe(second.refreshToken);
      const rows = await t.prisma.refreshToken.findMany({ where: { userId: user.id } });
      expect(new Set(rows.map((row) => row.familyId)).size).toBe(2);
    });

    it('matches the e-mail case-insensitively', async () => {
      const user = await createUser(t.prisma, { email: 'mixed@example.test' });
      const res = await t
        .post('/auth/login', { email: '  MIXED@example.TEST', password: user.password })
        .expect(200);
      expect(userDtoSchema.parse(res.body.user).id).toBe(user.id);
    });

    it('answers the same 401 INVALID_CREDENTIALS for a wrong password and an unknown e-mail', async () => {
      const user = await createUser(t.prisma);
      const wrongPassword = await t
        .post('/auth/login', { email: user.email, password: 'Wrong-pass1' })
        .expect(401);
      const unknownEmail = await t
        .post('/auth/login', { email: uniqueEmail('ghost'), password: TEST_PASSWORD })
        .expect(401);

      const a = expectError(wrongPassword, 401, ErrorCode.INVALID_CREDENTIALS);
      const b = expectError(unknownEmail, 401, ErrorCode.INVALID_CREDENTIALS);
      expect(a.error.message).toBe(b.error.message);
      expect(refreshSetCookie(wrongPassword)).toBeUndefined();
      expect(refreshSetCookie(unknownEmail)).toBeUndefined();
    });

    it('answers 401 INVALID_CREDENTIALS for an account without a password (Google only)', async () => {
      const email = uniqueEmail('google');
      await t.prisma.user.create({
        data: { email, name: 'Google Only', passwordHash: null, emailVerifiedAt: new Date() },
      });
      const res = await t.post('/auth/login', { email, password: TEST_PASSWORD }).expect(401);
      expectError(res, 401, ErrorCode.INVALID_CREDENTIALS);
    });

    it('answers 400 VALIDATION_ERROR for a missing password or a malformed e-mail', async () => {
      const res = await t.post('/auth/login', { email: 'nope' }).expect(400);
      const body = expectError(res, 400, ErrorCode.VALIDATION_ERROR);
      expect(body.error.details?.map((detail) => detail.path).sort()).toEqual([
        'email',
        'password',
      ]);
    });
  });

  describe('Origin check on POST /auth/* (spec 10.1 S4, Q20)', () => {
    it('register without Origin answers 403 FORBIDDEN', async () => {
      const res = await t.post(
        '/auth/register',
        { name: 'A', email: uniqueEmail(), password: TEST_PASSWORD },
        { origin: null },
      );
      expectError(res, 403, ErrorCode.FORBIDDEN);
      expect(await t.prisma.user.count()).toBe(0);
    });

    it('login with a foreign Origin answers 403 FORBIDDEN', async () => {
      const user = await createUser(t.prisma);
      const res = await t.post(
        '/auth/login',
        { email: user.email, password: user.password },
        { origin: FOREIGN_ORIGIN },
      );
      expectError(res, 403, ErrorCode.FORBIDDEN);
    });

    it('demo-login without Origin answers 403 FORBIDDEN', async () => {
      const res = await t.post('/auth/demo-login', undefined, { origin: null });
      expectError(res, 403, ErrorCode.FORBIDDEN);
    });

    it.each([
      ['refresh', '/auth/refresh'],
      ['logout', '/auth/logout'],
    ])('%s without an Origin header answers 403 FORBIDDEN', async (_name, path) => {
      const session = await registerAndLogin(t);
      const res = await t.post(path, undefined, { cookie: session.refreshCookie, origin: null });
      expectError(res, 403, ErrorCode.FORBIDDEN);
    });

    it.each([
      ['refresh', '/auth/refresh'],
      ['logout', '/auth/logout'],
    ])(
      '%s with a foreign Origin answers 403 FORBIDDEN and revokes nothing',
      async (_name, path) => {
        const session = await registerAndLogin(t);
        const res = await t.post(path, undefined, {
          cookie: session.refreshCookie,
          origin: FOREIGN_ORIGIN,
        });
        expectError(res, 403, ErrorCode.FORBIDDEN);
        expect(await t.prisma.refreshToken.count({ where: { revokedAt: null } })).toBe(1);
      },
    );

    it('accepts the allowed Origin when CORS_ORIGINS is configured with a trailing slash', async () => {
      const slash = await createTestApp({ env: { CORS_ORIGINS: `${TEST_ORIGIN}/` } });
      try {
        const session = await registerAndLogin(slash);
        await slash.post('/auth/refresh', undefined, { cookie: session.refreshCookie }).expect(200);
      } finally {
        await slash.close();
      }
    });
  });

  describe('GET/PATCH /users/me', () => {
    it('answers 401 UNAUTHORIZED without a token', async () => {
      const res = await t.get('/users/me').expect(401);
      expectError(res, 401, ErrorCode.UNAUTHORIZED);
    });

    it('answers 401 UNAUTHORIZED for garbage, wrongly signed, expired and unsigned tokens', async () => {
      const user = await createUser(t.prisma);
      const now = Math.floor(Date.now() / 1000);
      const payload = { sub: user.id, email: user.email };
      const signWith = (secret: string, extra: object) =>
        new JwtService({ secret }).signAsync({ ...payload, ...extra }, { algorithm: 'HS256' });
      const unsigned = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(
        JSON.stringify({ ...payload, exp: now + 600 }),
      ).toString('base64url')}.`;

      const tokens = [
        'not-a-jwt',
        await signWith('another-secret-that-is-at-least-32-chars', { exp: now + 600 }),
        await signWith(TEST_JWT_SECRET, { exp: now - 60 }),
        unsigned,
      ];
      for (const token of tokens) {
        const res = await t.get('/users/me', { token });
        expectError(res, 401, ErrorCode.UNAUTHORIZED);
      }
    });

    it('rejects a scheme other than Bearer', async () => {
      const session = await registerAndLogin(t);
      const res = await request(t.server)
        .get('/api/v1/users/me')
        .set('Authorization', `Token ${session.accessToken}`);
      expectError(res, 401, ErrorCode.UNAUTHORIZED);
    });

    it('returns the profile with a valid token', async () => {
      const session = await registerAndLogin(t, { name: 'Me', locale: 'en' });
      const res = await t.get('/users/me', { token: session.accessToken }).expect(200);
      expect(userDtoSchema.parse(res.body)).toMatchObject({
        id: session.user.id,
        email: session.email,
        name: 'Me',
        locale: 'en',
      });
    });

    it('answers 401 when the account was deleted after the token was issued', async () => {
      const session = await registerAndLogin(t);
      await t.prisma.user.delete({ where: { id: session.user.id } });
      const res = await t.get('/users/me', { token: session.accessToken });
      expectError(res, 401, ErrorCode.UNAUTHORIZED);
    });

    it('PATCH saves the locale and the name', async () => {
      const session = await registerAndLogin(t, { name: 'Before' });
      const res = await t
        .patch('/users/me', { locale: 'en', name: ' After ' }, { token: session.accessToken })
        .expect(200);
      expect(res.body).toMatchObject({ locale: 'en', name: 'After' });
      const stored = await t.prisma.user.findUniqueOrThrow({ where: { id: session.user.id } });
      expect({ locale: stored.locale, name: stored.name }).toEqual({ locale: 'en', name: 'After' });
    });

    it('PATCH saves the e-mail preference, on by default', async () => {
      const session = await registerAndLogin(t);
      expect(session.user.emailNotifications).toBe(true);
      const token = session.accessToken;
      const res = await t.patch('/users/me', { emailNotifications: false }, { token }).expect(200);
      expect(userDtoSchema.parse(res.body).emailNotifications).toBe(false);
      // Another field leaves it alone.
      await t.patch('/users/me', { locale: 'en' }, { token }).expect(200);
      const me = await t.get('/users/me', { token }).expect(200);
      expect(userDtoSchema.parse(me.body).emailNotifications).toBe(false);
    });

    it('PATCH with an empty body changes nothing', async () => {
      const session = await registerAndLogin(t, { name: 'Same' });
      const res = await t.patch('/users/me', {}, { token: session.accessToken }).expect(200);
      expect(res.body).toMatchObject({ id: session.user.id, name: 'Same' });
    });

    it.each([
      ['unsupported locale', { locale: 'fr' }, 'locale'],
      ['a non-boolean e-mail preference', { emailNotifications: 'no' }, 'emailNotifications'],
      ['empty name', { name: '   ' }, 'name'],
      ['name over 50 characters', { name: 'y'.repeat(51) }, 'name'],
    ])('PATCH answers 400 VALIDATION_ERROR for %s', async (_label, payload, path) => {
      const session = await registerAndLogin(t);
      const res = await t.patch('/users/me', payload, { token: session.accessToken }).expect(400);
      const body = expectError(res, 400, ErrorCode.VALIDATION_ERROR);
      expect(body.error.details?.map((detail) => detail.path)).toContain(path);
    });

    it('PATCH without a token answers 401', async () => {
      const res = await t.patch('/users/me', { locale: 'en' }).expect(401);
      expectError(res, 401, ErrorCode.UNAUTHORIZED);
    });
  });

  describe('POST /auth/refresh: rotation (US-AUTH-03, spec 5.3)', () => {
    it('rotates the cookie: new token, same family, old row revoked and linked', async () => {
      const session = await registerAndLogin(t);
      const res = await t
        .post('/auth/refresh', undefined, { cookie: session.refreshCookie })
        .expect(200);

      const body = authResponseSchema.parse(res.body);
      expect(body.user.id).toBe(session.user.id);
      const next = refreshSetCookie(res);
      expect(next?.value).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(next?.value).not.toBe(session.refreshToken);
      expect(next?.attributes).toMatchObject({ httponly: true, path: '/api/v1/auth' });

      // The new access token works.
      await t.get('/users/me', { token: body.accessToken }).expect(200);

      const oldRow = await t.prisma.refreshToken.findUniqueOrThrow({
        where: { tokenHash: hashRefreshToken(session.refreshToken) },
      });
      const newRow = await t.prisma.refreshToken.findUniqueOrThrow({
        where: { tokenHash: hashRefreshToken(next?.value ?? '') },
      });
      expect(oldRow.revokedAt).not.toBeNull();
      expect(oldRow.replacedById).toBe(newRow.id);
      expect(newRow.familyId).toBe(oldRow.familyId);
      expect(newRow.revokedAt).toBeNull();
    });

    it('can rotate repeatedly along the chain', async () => {
      const session = await registerAndLogin(t);
      let cookie = session.refreshCookie;
      for (let i = 0; i < 3; i += 1) {
        const res = await t.post('/auth/refresh', undefined, { cookie }).expect(200);
        cookie = refreshCookieHeader(refreshSetCookie(res)?.value ?? '');
      }
      expect(await t.prisma.refreshToken.count()).toBe(4);
      expect(await t.prisma.refreshToken.count({ where: { revokedAt: null } })).toBe(1);
    });

    it('answers 401 REFRESH_TOKEN_ROTATED for the old cookie within the 10 s grace, keeping the family alive', async () => {
      const session = await registerAndLogin(t);
      const rotated = await t
        .post('/auth/refresh', undefined, { cookie: session.refreshCookie })
        .expect(200);
      const newCookie = refreshCookieHeader(refreshSetCookie(rotated)?.value ?? '');

      const retry = await t.post('/auth/refresh', undefined, { cookie: session.refreshCookie });
      expectError(retry, 401, ErrorCode.REFRESH_TOKEN_ROTATED);
      // The browser keeps its (new) cookie: ROTATED must not clear it.
      expect(refreshSetCookie(retry)).toBeUndefined();

      await t.post('/auth/refresh', undefined, { cookie: newCookie }).expect(200);
    });

    it('revokes the whole family and answers REFRESH_TOKEN_REUSED when an old token returns after the grace', async () => {
      const session = await registerAndLogin(t);
      const rotated = await t
        .post('/auth/refresh', undefined, { cookie: session.refreshCookie })
        .expect(200);
      const newToken = refreshSetCookie(rotated)?.value ?? '';
      await ageRevocation(session.refreshToken);

      const reuse = await t.post('/auth/refresh', undefined, { cookie: session.refreshCookie });
      expectError(reuse, 401, ErrorCode.REFRESH_TOKEN_REUSED);
      const cleared = refreshSetCookie(reuse);
      expect(cleared?.value).toBe('');
      expect(cleared?.attributes).toMatchObject({ path: '/api/v1/auth' });

      // The successor died with the family.
      const successor = await t.post('/auth/refresh', undefined, {
        cookie: refreshCookieHeader(newToken),
      });
      expectError(successor, 401, ErrorCode.REFRESH_TOKEN_INVALID);
      expect(await t.prisma.refreshToken.count({ where: { revokedAt: null } })).toBe(0);
    });

    it('leaves the other sessions (families) of the user untouched on reuse', async () => {
      const user = await createUser(t.prisma);
      const laptop = await loginAs(t, user);
      const phone = await loginAs(t, user);
      await t.post('/auth/refresh', undefined, { cookie: laptop.refreshCookie }).expect(200);
      await ageRevocation(laptop.refreshToken);

      const reuse = await t.post('/auth/refresh', undefined, { cookie: laptop.refreshCookie });
      expectError(reuse, 401, ErrorCode.REFRESH_TOKEN_REUSED);
      await t.post('/auth/refresh', undefined, { cookie: phone.refreshCookie }).expect(200);
    });

    it('lets exactly one of two parallel refreshes with the same cookie win', async () => {
      const session = await registerAndLogin(t);
      const [a, b] = await Promise.all([
        t.post('/auth/refresh', undefined, { cookie: session.refreshCookie }),
        t.post('/auth/refresh', undefined, { cookie: session.refreshCookie }),
      ]);
      expect([a.status, b.status].sort()).toEqual([200, 401]);
      const loser = a.status === 401 ? a : b;
      expectError(loser, 401, ErrorCode.REFRESH_TOKEN_ROTATED);
      // Exactly one successor was created.
      expect(await t.prisma.refreshToken.count()).toBe(2);
      expect(await t.prisma.refreshToken.count({ where: { revokedAt: null } })).toBe(1);
    });

    it('answers 401 REFRESH_TOKEN_INVALID without a cookie or with a malformed / unknown token', async () => {
      const unknown = refreshCookieHeader('A'.repeat(43));
      for (const cookie of [undefined, refreshCookieHeader('short'), unknown]) {
        const res = await t.post('/auth/refresh', undefined, cookie ? { cookie } : {});
        expectError(res, 401, ErrorCode.REFRESH_TOKEN_INVALID);
      }
    });

    it('clears the cookie when the token is invalid', async () => {
      const res = await t.post('/auth/refresh', undefined, {
        cookie: refreshCookieHeader('A'.repeat(43)),
      });
      expectError(res, 401, ErrorCode.REFRESH_TOKEN_INVALID);
      expect(refreshSetCookie(res)?.value).toBe('');
    });

    it('answers 401 REFRESH_TOKEN_INVALID for an expired token', async () => {
      const session = await registerAndLogin(t);
      await t.prisma.refreshToken.updateMany({
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      const res = await t.post('/auth/refresh', undefined, { cookie: session.refreshCookie });
      expectError(res, 401, ErrorCode.REFRESH_TOKEN_INVALID);
    });
  });

  describe('POST /auth/logout (US-AUTH-04)', () => {
    it('answers 204, clears the cookie, and the token no longer refreshes', async () => {
      const session = await registerAndLogin(t);
      const res = await t
        .post('/auth/logout', undefined, { cookie: session.refreshCookie })
        .expect(204);
      const cleared = refreshSetCookie(res);
      expect(cleared?.value).toBe('');
      expect(cleared?.attributes).toMatchObject({ path: '/api/v1/auth', httponly: true });

      const refresh = await t.post('/auth/refresh', undefined, { cookie: session.refreshCookie });
      expectError(refresh, 401, ErrorCode.REFRESH_TOKEN_INVALID);
    });

    it('is idempotent: no cookie, an unknown token and a repeated logout all answer 204', async () => {
      const session = await registerAndLogin(t);
      await t.post('/auth/logout').expect(204);
      await t
        .post('/auth/logout', undefined, { cookie: refreshCookieHeader('A'.repeat(43)) })
        .expect(204);
      await t.post('/auth/logout', undefined, { cookie: session.refreshCookie }).expect(204);
      await t.post('/auth/logout', undefined, { cookie: session.refreshCookie }).expect(204);
    });

    it('leaves the access token usable until it expires (stateless JWT)', async () => {
      const session = await registerAndLogin(t);
      await t.post('/auth/logout', undefined, { cookie: session.refreshCookie }).expect(204);
      await t.get('/users/me', { token: session.accessToken }).expect(200);
    });

    it('also revokes the successor of an already-rotated token (whole family, AC1)', async () => {
      const session = await registerAndLogin(t);
      const rotated = await t
        .post('/auth/refresh', undefined, { cookie: session.refreshCookie })
        .expect(200);
      const successorCookie = refreshCookieHeader(refreshSetCookie(rotated)?.value ?? '');

      // A stale tab logs out with the previous token.
      await t.post('/auth/logout', undefined, { cookie: session.refreshCookie }).expect(204);

      const refresh = await t.post('/auth/refresh', undefined, { cookie: successorCookie });
      expectError(refresh, 401, ErrorCode.REFRESH_TOKEN_INVALID);
    });
  });

  describe('POST /auth/demo-login (US-DEMO-01)', () => {
    it('answers 404 NOT_FOUND when DEMO_MODE=false', async () => {
      await createUser(t.prisma, { email: 'an@taskflow.test' });
      const res = await t.post('/auth/demo-login').expect(404);
      expectError(res, 404, ErrorCode.NOT_FOUND);
      expect(refreshSetCookie(res)).toBeUndefined();
    });

    describe('with DEMO_MODE=true', () => {
      let demo: TestApp;

      beforeAll(async () => {
        demo = await createTestApp({ env: { DEMO_MODE: 'true' } });
      });
      afterAll(() => demo.close());
      beforeEach(() => resetDb(demo.prisma));

      it('logs in as DEMO_USER_EMAIL and sets the refresh cookie', async () => {
        const user = await createUser(demo.prisma, { email: 'an@taskflow.test', name: 'An' });
        const res = await demo.post('/auth/demo-login').expect(200);
        expect(authResponseSchema.parse(res.body).user).toMatchObject({
          id: user.id,
          email: 'an@taskflow.test',
        });
        expect(refreshSetCookie(res)?.attributes).toMatchObject({ httponly: true });
      });

      it('answers 404 when the demo user has not been seeded', async () => {
        const res = await demo.post('/auth/demo-login').expect(404);
        expectError(res, 404, ErrorCode.NOT_FOUND);
      });
    });
  });

  describe('Google OAuth entry points (US-AUTH-05 AC6)', () => {
    it('GET /auth/google redirects to /login?error=OAUTH_DISABLED when Google is not configured', async () => {
      const res = await t.get('/auth/google').expect(302);
      expect(res.headers.location).toBe(`${TEST_ORIGIN}/login?error=OAUTH_DISABLED`);
      expect(refreshSetCookie(res)).toBeUndefined();
    });

    it('GET /auth/google/callback redirects to OAUTH_DISABLED when Google is not configured', async () => {
      const res = await t.get('/auth/google/callback?code=abc&state=xyz').expect(302);
      expect(res.headers.location).toBe(`${TEST_ORIGIN}/login?error=OAUTH_DISABLED`);
    });

    describe('with Google configured (no network: Google is never contacted)', () => {
      let google: TestApp;

      beforeAll(async () => {
        google = await createTestApp({
          env: {
            GOOGLE_CLIENT_ID: 'fake-client-id.apps.googleusercontent.com',
            GOOGLE_CLIENT_SECRET: 'fake-client-secret',
            GOOGLE_CALLBACK_URL: 'http://localhost:3000/api/v1/auth/google/callback',
          },
        });
      });
      afterAll(() => google.close());
      beforeEach(() => resetDb(google.prisma));

      it('GET /auth/google redirects to Google with a state that is also stored in tf_oauth_state', async () => {
        const res = await google.get('/auth/google').expect(302);
        const location = new URL(res.headers.location as string);
        expect(location.origin).toBe('https://accounts.google.com');
        expect(location.searchParams.get('client_id')).toBe(
          'fake-client-id.apps.googleusercontent.com',
        );
        const state = location.searchParams.get('state');
        expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/);

        const cookie = (res.headers['set-cookie'] as unknown as string[]).find((line) =>
          line.startsWith('tf_oauth_state='),
        );
        expect(cookie).toContain(`tf_oauth_state=${state}`);
        expect(cookie).toContain('HttpOnly');
        expect(cookie).toContain('Path=/api/v1/auth/google');
      });

      it.each([
        ['a state that does not match the cookie', '?code=abc&state=forged', 'tf_oauth_state=real'],
        ['a missing state cookie', '?code=abc&state=forged', undefined],
        ['a cancelled consent', '?error=access_denied&state=real', 'tf_oauth_state=real'],
        ['a missing code', '?state=real', 'tf_oauth_state=real'],
      ])(
        'callback with %s redirects to OAUTH_FAILED and sets no session',
        async (_label, query, cookie) => {
          const res = await google
            .get(`/auth/google/callback${query}`, cookie ? { cookie } : {})
            .expect(302);
          expect(res.headers.location).toBe(`${TEST_ORIGIN}/login?error=OAUTH_FAILED`);
          expect(refreshSetCookie(res)).toBeUndefined();
          expect(await google.prisma.user.count()).toBe(0);
        },
      );
    });
  });

  describe('rate limits (US-AUTH-02 AC3, spec 10.1 S8)', () => {
    let limited: TestApp;

    beforeAll(async () => {
      // The defaults of the spec: 10 logins and 5 registrations per minute and IP.
      limited = await createTestApp({
        env: { THROTTLE_LOGIN_PER_MIN: '10', THROTTLE_REGISTER_PER_MIN: '5' },
      });
    });
    afterAll(() => limited.close());
    beforeEach(() => resetDb(limited.prisma));

    it('answers 429 RATE_LIMITED with Retry-After on the 11th login within a minute', async () => {
      const user = await createUser(limited.prisma);
      for (let attempt = 1; attempt <= 10; attempt += 1) {
        await limited
          .post('/auth/login', { email: user.email, password: user.password })
          .expect(200);
      }
      const res = await limited.post('/auth/login', {
        email: user.email,
        password: user.password,
      });
      expectError(res, 429, ErrorCode.RATE_LIMITED);
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    });

    it('answers 429 on the 6th registration within a minute', async () => {
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        await limited
          .post('/auth/register', { name: 'R', email: uniqueEmail(), password: TEST_PASSWORD })
          .expect(201);
      }
      const res = await limited.post('/auth/register', {
        name: 'R',
        email: uniqueEmail(),
        password: TEST_PASSWORD,
      });
      expectError(res, 429, ErrorCode.RATE_LIMITED);
      expect(res.headers['retry-after']).toBeDefined();
    });
  });
});
