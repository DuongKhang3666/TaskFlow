import type { INestApplication } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { ErrorCode } from '@taskflow/shared';
import request from 'supertest';
import { configureApp } from '../app.setup';
import { AppError } from '../common/errors/app-error';
import { AllExceptionsFilter } from '../common/filters/all-exceptions.filter';
import { OriginGuard } from '../common/guards/origin.guard';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';
import { AppConfig, loadAppConfig } from '../config/app-config';
import { AuthController } from './auth.controller';
import { AuthService, type IssuedSession } from './auth.service';
import { GoogleCallbackGuard } from './google/google-callback.guard';
import { GoogleStrategy, googleStrategyProvider } from './google/google.strategy';

const WEB = 'http://localhost:5173';
const baseEnv = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://unused',
  WEB_URL: WEB,
  CORS_ORIGINS: `${WEB},http://127.0.0.1:5173`,
  JWT_ACCESS_SECRET: 'controller-test-secret-controller-test-1',
  REFRESH_TOKEN_TTL_DAYS: '7',
};
const GOOGLE_ENV = {
  GOOGLE_CLIENT_ID: 'fake-client-id',
  GOOGLE_CLIENT_SECRET: 'fake-client-secret',
  GOOGLE_CALLBACK_URL: `${WEB}/api/v1/auth/google/callback`,
};

const RAW_REFRESH = 'A'.repeat(43);
const session: IssuedSession = {
  body: {
    accessToken: 'access-token',
    user: {
      id: '00000000-0000-4000-8000-000000000001',
      email: 'an@example.com',
      name: 'An',
      avatarUrl: null,
      locale: 'vi',
      hasPassword: true,
      googleLinked: false,
      emailNotifications: true,
      createdAt: '2026-12-12T08:00:00.000Z',
    },
  },
  refreshToken: 'B'.repeat(43),
};

function authMock() {
  return {
    register: jest.fn().mockResolvedValue(session),
    login: jest.fn().mockResolvedValue(session),
    demoLogin: jest.fn().mockResolvedValue(session),
    refresh: jest.fn().mockResolvedValue(session),
    logout: jest.fn().mockResolvedValue(undefined),
    issueSession: jest.fn().mockResolvedValue(session),
    handleGoogleProfile: jest.fn(),
  };
}

async function createApp(env: Record<string, string> = {}) {
  const config = loadAppConfig({ ...baseEnv, ...env });
  const auth = authMock();
  const moduleRef = await Test.createTestingModule({
    imports: [
      ThrottlerModule.forRoot({ throttlers: [{ name: 'default', ttl: 60_000, limit: 1_000 }] }),
    ],
    controllers: [AuthController],
    providers: [
      { provide: AppConfig, useValue: config },
      { provide: AuthService, useValue: auth },
      googleStrategyProvider,
      GoogleCallbackGuard,
      OriginGuard,
      RateLimitGuard,
      { provide: APP_FILTER, useClass: AllExceptionsFilter },
    ],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: false,
    logger: false,
  });
  configureApp(app);
  await app.init();
  return { app, auth, moduleRef };
}

function setCookies(res: request.Response): string[] {
  const header = res.headers['set-cookie'] as string[] | string | undefined;
  return header === undefined ? [] : Array.isArray(header) ? header : [header];
}

function cookieNamed(res: request.Response, name: string): string | undefined {
  return setCookies(res).find((cookie) => cookie.startsWith(`${name}=`));
}

describe('AuthController (HTTP)', () => {
  let app: INestApplication;
  let auth: ReturnType<typeof authMock>;

  beforeAll(async () => {
    ({ app, auth } = await createApp({ THROTTLE_LOGIN_PER_MIN: '3' }));
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  const http = () => request(app.getHttpServer());
  /** Every POST /auth/* needs an allowed Origin (Q20), as a browser on the web app sends it. */
  const post = (path: string) => http().post(`/api/v1/auth/${path}`).set('Origin', WEB);

  describe('POST /auth/register', () => {
    it('201 + AuthResponse + tf_refresh cookie with the spec flags', async () => {
      const res = await post('register')
        .send({ name: 'An', email: '  An@Example.com ', password: 'secret123', locale: 'en' })
        .expect(201);

      expect(res.body).toEqual(session.body);
      expect(auth.register).toHaveBeenCalledWith(
        { name: 'An', email: 'an@example.com', password: 'secret123', locale: 'en' },
        expect.objectContaining({ ip: expect.any(String) }),
      );
      const cookie = cookieNamed(res, 'tf_refresh') ?? '';
      expect(cookie).toContain(`tf_refresh=${session.refreshToken}`);
      expect(cookie).toContain('Max-Age=604800');
      expect(cookie).toContain('Path=/api/v1/auth');
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('SameSite=Lax');
      expect(cookie).not.toContain('Secure');
    });

    it('400 VALIDATION_ERROR with details[].path, service not called', async () => {
      const res = await post('register')
        .send({ name: '', email: 'nope', password: 'short' })
        .expect(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details.map((d: { path: string }) => d.path)).toEqual(
        expect.arrayContaining(['name', 'email', 'password']),
      );
      expect(auth.register).not.toHaveBeenCalled();
    });

    it('maps EMAIL_TAKEN to 409', async () => {
      auth.register.mockRejectedValueOnce(new AppError(ErrorCode.EMAIL_TAKEN));
      const res = await post('register')
        .send({ name: 'An', email: 'an@example.com', password: 'secret123' })
        .expect(409);
      expect(res.body.error.code).toBe('EMAIL_TAKEN');
    });
  });

  describe('POST /auth/login', () => {
    it('200 + cookie; rate limited per IP with Retry-After (THROTTLE_LOGIN_PER_MIN)', async () => {
      const body = { email: 'an@example.com', password: 'secret123' };
      for (let i = 0; i < 3; i += 1) {
        const ok = await post('login').send(body).expect(200);
        expect(cookieNamed(ok, 'tf_refresh')).toBeDefined();
      }
      const limited = await post('login').send(body).expect(429);
      expect(limited.body.error.code).toBe('RATE_LIMITED');
      expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
      expect(auth.login).toHaveBeenCalledTimes(3);
    });
  });

  describe('POST /auth/refresh', () => {
    const refresh = (origin: string, cookie = `tf_refresh=${RAW_REFRESH}`) =>
      http().post('/api/v1/auth/refresh').set('Cookie', cookie).set('Origin', origin);

    it('rotates: reads the cookie, answers 200 with a new cookie', async () => {
      const res = await refresh(WEB).expect(200);
      expect(auth.refresh).toHaveBeenCalledWith(RAW_REFRESH, expect.any(Object));
      expect(res.body).toEqual(session.body);
      expect(cookieNamed(res, 'tf_refresh')).toContain(`tf_refresh=${session.refreshToken}`);
    });

    it.each([ErrorCode.REFRESH_TOKEN_INVALID, ErrorCode.REFRESH_TOKEN_REUSED])(
      '%s clears the cookie',
      async (code) => {
        auth.refresh.mockRejectedValueOnce(new AppError(code));
        const res = await refresh(WEB).expect(401);
        expect(res.body.error.code).toBe(code);
        const cleared = cookieNamed(res, 'tf_refresh') ?? '';
        expect(cleared).toMatch(/^tf_refresh=;/);
        expect(cleared).toContain('Path=/api/v1/auth');
        expect(cleared).toContain('Expires=Thu, 01 Jan 1970');
      },
    );

    it('REFRESH_TOKEN_ROTATED keeps the cookie', async () => {
      auth.refresh.mockRejectedValueOnce(new AppError(ErrorCode.REFRESH_TOKEN_ROTATED));
      const res = await refresh(WEB).expect(401);
      expect(res.body.error.code).toBe('REFRESH_TOKEN_ROTATED');
      expect(cookieNamed(res, 'tf_refresh')).toBeUndefined();
    });

    it('passes null when there is no cookie', async () => {
      await refresh(WEB, 'other=1').expect(200);
      expect(auth.refresh).toHaveBeenCalledWith(null, expect.any(Object));
    });

    it('is POST only', async () => {
      await http().get('/api/v1/auth/refresh').set('Origin', WEB).expect(404);
    });
  });

  describe('POST /auth/logout', () => {
    it('204, revokes the cookie token and clears the cookie', async () => {
      const res = await http()
        .post('/api/v1/auth/logout')
        .set('Origin', WEB)
        .set('Cookie', `tf_refresh=${RAW_REFRESH}`)
        .expect(204);
      expect(auth.logout).toHaveBeenCalledWith(RAW_REFRESH);
      expect(cookieNamed(res, 'tf_refresh')).toMatch(/^tf_refresh=;/);
    });

    it('is idempotent without a cookie', async () => {
      await http().post('/api/v1/auth/logout').set('Origin', WEB).expect(204);
      expect(auth.logout).toHaveBeenCalledWith(null);
    });
  });

  it('POST /auth/demo-login maps NOT_FOUND to 404', async () => {
    auth.demoLogin.mockRejectedValueOnce(AppError.notFound());
    await post('demo-login').expect(404);
  });

  it('GET /auth/google -> 302 /login?error=OAUTH_DISABLED when Google is not configured', async () => {
    const res = await http().get('/api/v1/auth/google').expect(302);
    expect(res.headers.location).toBe(`${WEB}/login?error=OAUTH_DISABLED`);
    expect(cookieNamed(res, 'tf_oauth_state')).toBeUndefined();
  });

  it('GET /auth/google/callback -> OAUTH_DISABLED when Google is not configured', async () => {
    const res = await http().get('/api/v1/auth/google/callback?code=c&state=s').expect(302);
    expect(res.headers.location).toBe(`${WEB}/login?error=OAUTH_DISABLED`);
    expect(auth.handleGoogleProfile).not.toHaveBeenCalled();
  });
});

describe('AuthController Origin check on every POST /auth/* (Q20)', () => {
  let app: INestApplication;
  let auth: ReturnType<typeof authMock>;

  beforeAll(async () => {
    // Own app instance so these requests do not consume the login rate limit of the suite above.
    ({ app, auth } = await createApp());
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  const http = () => request(app.getHttpServer());

  const routes = [
    ['register', { name: 'An', email: 'an@example.com', password: 'secret123' }],
    ['login', { email: 'an@example.com', password: 'secret123' }],
    ['demo-login', undefined],
    ['refresh', undefined],
    ['logout', undefined],
  ] as const;
  const services = {
    register: 'register',
    login: 'login',
    'demo-login': 'demoLogin',
    refresh: 'refresh',
    logout: 'logout',
  } as const;

  describe.each(routes)('POST /auth/%s', (path, body) => {
    it.each([
      ['missing', undefined],
      ['foreign', 'https://evil.example'],
      ['look-alike', 'http://localhost:5173.evil.example'],
      ['null', 'null'],
    ])('%s Origin -> 403 FORBIDDEN, service not called, no cookie', async (_label, origin) => {
      const req = http().post(`/api/v1/auth/${path}`).set('Cookie', `tf_refresh=${RAW_REFRESH}`);
      const res = await (origin ? req.set('Origin', origin) : req).send(body).expect(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
      expect(auth[services[path]]).not.toHaveBeenCalled();
      expect(cookieNamed(res, 'tf_refresh')).toBeUndefined();
    });

    it('accepts another origin of CORS_ORIGINS, case-insensitively', async () => {
      const res = await http()
        .post(`/api/v1/auth/${path}`)
        .set('Origin', 'HTTP://127.0.0.1:5173')
        .send(body);
      expect(res.status).toBeLessThan(300);
      expect(auth[services[path]]).toHaveBeenCalledTimes(1);
    });
  });
});

describe('AuthController Google flow (configured)', () => {
  let app: INestApplication;
  let auth: ReturnType<typeof authMock>;
  let strategy: GoogleStrategy;

  beforeAll(async () => {
    const created = await createApp({ ...GOOGLE_ENV, COOKIE_SECURE: 'true' });
    ({ app, auth } = created);
    strategy = created.moduleRef.get(GoogleStrategy);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  const http = () => request(app.getHttpServer());

  /** Replaces the network calls to Google (code exchange + userinfo). */
  function stubGoogle(profileJson: Record<string, unknown>) {
    const oauth2 = (
      strategy as unknown as {
        _oauth2: {
          getOAuthAccessToken: (
            code: string,
            params: unknown,
            cb: (err: unknown, at?: string, rt?: string, results?: unknown) => void,
          ) => void;
        };
      }
    )._oauth2;
    jest
      .spyOn(oauth2, 'getOAuthAccessToken')
      .mockImplementation((_code, _params, cb) => cb(null, 'google-at', 'google-rt', {}));
    jest.spyOn(strategy, 'userProfile').mockImplementation((_token, done) =>
      done(null, {
        provider: 'google',
        id: profileJson.sub,
        displayName: profileJson.name,
        emails: [{ value: profileJson.email, verified: profileJson.email_verified }],
        photos: [{ value: profileJson.picture }],
        _json: profileJson,
      }),
    );
  }

  async function startFlow(): Promise<{ state: string; cookie: string }> {
    const res = await http().get('/api/v1/auth/google').expect(302);
    const location = new URL(res.headers.location ?? '');
    const cookie = cookieNamed(res, 'tf_oauth_state') ?? '';
    const state = location.searchParams.get('state') ?? '';
    return { state, cookie: cookie.split(';')[0] ?? '' };
  }

  it('GET /auth/google -> 302 to Google with a state that matches the tf_oauth_state cookie', async () => {
    const res = await http().get('/api/v1/auth/google').expect(302);
    const location = new URL(res.headers.location ?? '');
    expect(location.origin).toBe('https://accounts.google.com');
    expect(location.searchParams.get('scope')).toBe('openid email profile');
    expect(location.searchParams.get('redirect_uri')).toBe(GOOGLE_ENV.GOOGLE_CALLBACK_URL);
    const state = location.searchParams.get('state') ?? '';
    expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const cookie = cookieNamed(res, 'tf_oauth_state') ?? '';
    expect(cookie).toContain(`tf_oauth_state=${state}`);
    expect(cookie).toContain('Max-Age=600');
    expect(cookie).toContain('Path=/api/v1/auth/google');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Lax');
  });

  it('callback with a valid state: sets tf_refresh and redirects to /auth/callback with the notice', async () => {
    stubGoogle({
      sub: 'google-sub-1',
      email: 'An@Example.com',
      email_verified: true,
      name: 'An',
      picture: 'https://lh3.googleusercontent.com/a/p',
    });
    const user = { id: session.body.user.id, email: 'an@example.com' };
    auth.handleGoogleProfile.mockResolvedValue({
      ok: true,
      user,
      created: false,
      notice: 'PASSWORD_DISABLED',
    });
    const { state, cookie } = await startFlow();

    const res = await http()
      .get(`/api/v1/auth/google/callback?code=auth-code&state=${state}`)
      .set('Cookie', cookie)
      .expect(302);

    expect(res.headers.location).toBe(`${WEB}/auth/callback?notice=PASSWORD_DISABLED`);
    expect(auth.handleGoogleProfile).toHaveBeenCalledWith({
      sub: 'google-sub-1',
      email: 'an@example.com',
      emailVerified: true,
      name: 'An',
      avatarUrl: 'https://lh3.googleusercontent.com/a/p',
    });
    expect(auth.issueSession).toHaveBeenCalledWith(user, expect.any(Object));
    const refresh = cookieNamed(res, 'tf_refresh') ?? '';
    expect(refresh).toContain(`tf_refresh=${session.refreshToken}`);
    expect(refresh).toContain('Secure');
    expect(cookieNamed(res, 'tf_oauth_state')).toMatch(/^tf_oauth_state=;/);
    // No token anywhere in the redirect URL (US-AUTH-05 AC5).
    expect(res.headers.location).not.toContain(session.refreshToken);
    expect(res.headers.location).not.toContain(session.body.accessToken);
  });

  it('callback without notice redirects to plain /auth/callback', async () => {
    stubGoogle({ sub: 's', email: 'b@example.com', email_verified: true, name: 'B' });
    auth.handleGoogleProfile.mockResolvedValue({
      ok: true,
      user: { id: 'u', email: 'b@example.com' },
      created: true,
      notice: null,
    });
    const { state, cookie } = await startFlow();
    const res = await http()
      .get(`/api/v1/auth/google/callback?code=c&state=${state}`)
      .set('Cookie', cookie)
      .expect(302);
    expect(res.headers.location).toBe(`${WEB}/auth/callback`);
  });

  it('OAUTH_EMAIL_UNVERIFIED from handleGoogleProfile -> /login?error=OAUTH_EMAIL_UNVERIFIED, no session', async () => {
    stubGoogle({ sub: 's', email: 'c@example.com', email_verified: false, name: 'C' });
    auth.handleGoogleProfile.mockResolvedValue({ ok: false, error: 'OAUTH_EMAIL_UNVERIFIED' });
    const { state, cookie } = await startFlow();
    const res = await http()
      .get(`/api/v1/auth/google/callback?code=c&state=${state}`)
      .set('Cookie', cookie)
      .expect(302);
    expect(res.headers.location).toBe(`${WEB}/login?error=OAUTH_EMAIL_UNVERIFIED`);
    expect(auth.handleGoogleProfile.mock.calls[0][0].emailVerified).toBe(false);
    expect(auth.issueSession).not.toHaveBeenCalled();
    expect(cookieNamed(res, 'tf_refresh')).toBeUndefined();
  });

  it.each([
    ['state mismatch', (s: string) => `code=c&state=${s}x`, true],
    ['missing state cookie', (s: string) => `code=c&state=${s}`, false],
    ['user cancelled consent', (s: string) => `error=access_denied&state=${s}`, true],
    ['missing code', (s: string) => `state=${s}`, true],
  ])('%s -> /login?error=OAUTH_FAILED', async (_label, query, sendCookie) => {
    const { state, cookie } = await startFlow();
    const req = http().get(`/api/v1/auth/google/callback?${query(state)}`);
    const res = await (sendCookie ? req.set('Cookie', cookie) : req).expect(302);
    expect(res.headers.location).toBe(`${WEB}/login?error=OAUTH_FAILED`);
    expect(auth.handleGoogleProfile).not.toHaveBeenCalled();
    expect(cookieNamed(res, 'tf_oauth_state')).toMatch(/^tf_oauth_state=;/);
  });

  it('a failing code exchange -> OAUTH_FAILED', async () => {
    const oauth2 = (
      strategy as unknown as {
        _oauth2: { getOAuthAccessToken: (c: string, p: unknown, cb: (e: unknown) => void) => void };
      }
    )._oauth2;
    jest
      .spyOn(oauth2, 'getOAuthAccessToken')
      .mockImplementation((_c, _p, cb) =>
        cb({ statusCode: 400, data: '{"error":"invalid_grant"}' }),
      );
    const { state, cookie } = await startFlow();
    const res = await http()
      .get(`/api/v1/auth/google/callback?code=c&state=${state}`)
      .set('Cookie', cookie)
      .expect(302);
    expect(res.headers.location).toBe(`${WEB}/login?error=OAUTH_FAILED`);
  });
});
