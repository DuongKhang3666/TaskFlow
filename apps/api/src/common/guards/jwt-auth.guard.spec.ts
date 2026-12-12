import { Controller, Get, type INestApplication } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AccessTokenService } from '../../auth/access-token.service';
import { JwtStrategy } from '../../auth/jwt.strategy';
import { AppConfig, loadAppConfig } from '../../config/app-config';
import { CurrentUser } from '../decorators/current-user';
import { Public } from '../decorators/public';
import { AllExceptionsFilter } from '../filters/all-exceptions.filter';
import type { AuthUser } from '../http/request-context';
import { JwtAuthGuard } from './jwt-auth.guard';

const SECRET = 'guard-test-secret-guard-test-secret-1234';
const config = loadAppConfig({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://unused',
  WEB_URL: 'http://localhost:5173',
  CORS_ORIGINS: 'http://localhost:5173',
  JWT_ACCESS_SECRET: SECRET,
  JWT_ACCESS_TTL: '15m',
});

@Controller('probe')
class ProbeController {
  @Public()
  @Get('open')
  open(): { ok: boolean } {
    return { ok: true };
  }

  @Get('closed')
  closed(@CurrentUser() user: AuthUser): AuthUser {
    return user;
  }
}

@Public()
@Controller('public-class')
class PublicClassController {
  @Get()
  get(): { ok: boolean } {
    return { ok: true };
  }
}

const user = { id: '00000000-0000-4000-8000-000000000001', email: 'an@example.com' };

function b64url(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

describe('JwtAuthGuard (global) + @Public() + @CurrentUser()', () => {
  let app: INestApplication;
  let tokens: AccessTokenService;
  const raw = new JwtService({ secret: SECRET });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [PassportModule, JwtModule.register({ secret: SECRET })],
      controllers: [ProbeController, PublicClassController],
      providers: [
        { provide: AppConfig, useValue: config },
        AccessTokenService,
        JwtStrategy,
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
    tokens = app.get(AccessTokenService);
  });

  afterAll(async () => {
    await app.close();
  });

  const closed = (authorization?: string) => {
    const req = request(app.getHttpServer()).get('/probe/closed');
    return authorization ? req.set('Authorization', authorization) : req;
  };

  it('lets @Public() handlers and controllers through without a token', async () => {
    await request(app.getHttpServer()).get('/probe/open').expect(200, { ok: true });
    await request(app.getHttpServer()).get('/public-class').expect(200, { ok: true });
  });

  it('sets request.user to exactly { id, email } for a valid token', async () => {
    const token = await tokens.sign(user);
    await closed(`Bearer ${token}`).expect(200, user);
  });

  it('signs HS256 tokens with { sub, email } and the configured TTL', async () => {
    const token = await tokens.sign(user);
    const [header, payload] = token.split('.');
    expect(JSON.parse(Buffer.from(header ?? '', 'base64url').toString())).toMatchObject({
      alg: 'HS256',
    });
    const claims = JSON.parse(Buffer.from(payload ?? '', 'base64url').toString()) as Record<
      string,
      number | string
    >;
    expect(claims).toMatchObject({ sub: user.id, email: user.email });
    expect(Number(claims.exp) - Number(claims.iat)).toBe(15 * 60);
  });

  it.each([
    ['no header', undefined],
    ['not a bearer', 'Basic abc'],
    ['garbage', 'Bearer not.a.jwt'],
  ])('401 UNAUTHORIZED: %s', async (_label, authorization) => {
    const res = await closed(authorization).expect(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('401 for an expired token', async () => {
    const past = Math.floor(Date.now() / 1000) - 60;
    const token = await raw.signAsync({
      sub: user.id,
      email: user.email,
      iat: past - 900,
      exp: past,
    });
    const res = await closed(`Bearer ${token}`).expect(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('401 for a token signed with another secret', async () => {
    const token = await raw.signAsync(
      { sub: user.id, email: user.email },
      { secret: 'another-secret-another-secret-another-1' },
    );
    await closed(`Bearer ${token}`).expect(401);
  });

  it('401 for another algorithm (HS512) or alg=none', async () => {
    const hs512 = await raw.signAsync({ sub: user.id, email: user.email }, { algorithm: 'HS512' });
    await closed(`Bearer ${hs512}`).expect(401);
    const none = `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url({ sub: user.id, email: user.email })}.`;
    await closed(`Bearer ${none}`).expect(401);
  });

  it('401 for a validly signed token without the expected claims', async () => {
    const token = await raw.signAsync({ email: user.email });
    await closed(`Bearer ${token}`).expect(401);
  });

  it('AccessTokenService.verify tells expired tokens apart from invalid ones', async () => {
    const past = Math.floor(Date.now() / 1000) - 60;
    const expired = await raw.signAsync({
      sub: user.id,
      email: user.email,
      iat: past - 900,
      exp: past,
    });
    await expect(tokens.verify(expired)).resolves.toEqual({ ok: false, reason: 'expired' });
    await expect(tokens.verify('nope')).resolves.toEqual({ ok: false, reason: 'invalid' });
    await expect(tokens.verify(await tokens.sign(user))).resolves.toEqual({ ok: true, user });
  });
});
