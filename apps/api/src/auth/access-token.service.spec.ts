import { JwtService } from '@nestjs/jwt';
import { loadAppConfig } from '../config/app-config';
import { AccessTokenService, durationToSeconds } from './access-token.service';

const SECRET = 'access-token-test-secret-access-token-1';
const config = loadAppConfig({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://unused',
  WEB_URL: 'http://localhost:5173',
  CORS_ORIGINS: 'http://localhost:5173',
  JWT_ACCESS_SECRET: SECRET,
  JWT_ACCESS_TTL: '15m',
});
const user = { id: '00000000-0000-4000-8000-000000000001', email: 'an@example.com' };

function setup() {
  const jwt = new JwtService({ secret: SECRET });
  return { jwt, service: new AccessTokenService(jwt, config) };
}

describe('durationToSeconds', () => {
  it.each([
    ['30s', 30],
    ['15m', 900],
    ['2h', 7200],
    ['7d', 604_800],
  ])('%s -> %d', (value, seconds) => {
    expect(durationToSeconds(value)).toBe(seconds);
  });

  it('rejects other shapes', () => {
    expect(() => durationToSeconds('15 minutes')).toThrow();
  });
});

describe('AccessTokenService', () => {
  it('signs HS256 { sub, email } that expires after JWT_ACCESS_TTL', async () => {
    const { jwt, service } = setup();
    const token = await service.sign(user);
    const header = JSON.parse(
      Buffer.from(token.split('.')[0] ?? '', 'base64url').toString(),
    ) as Record<string, unknown>;
    expect(header.alg).toBe('HS256');
    const payload = jwt.decode<{ sub: string; email: string; iat: number; exp: number }>(token);
    expect(payload).toMatchObject({ sub: user.id, email: user.email });
    expect(payload.exp - payload.iat).toBe(900);
  });

  describe('verify (Socket.IO handshake helper)', () => {
    it('valid token -> { ok: true, user: { id, email } }', async () => {
      const { service } = setup();
      await expect(service.verify(await service.sign(user))).resolves.toEqual({ ok: true, user });
    });

    it('expired token -> reason expired', async () => {
      const { jwt, service } = setup();
      const token = await jwt.signAsync(
        { sub: user.id, email: user.email },
        { algorithm: 'HS256', expiresIn: -10 },
      );
      await expect(service.verify(token)).resolves.toEqual({ ok: false, reason: 'expired' });
    });

    it.each([
      ['garbage', async () => 'not-a-jwt'],
      [
        'wrong secret',
        () =>
          new JwtService({ secret: 'some-other-secret-some-other-secret-12' }).signAsync({
            sub: user.id,
            email: user.email,
          }),
      ],
      [
        'alg none',
        async () =>
          `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(
            JSON.stringify({ sub: user.id, email: user.email }),
          ).toString('base64url')}.`,
      ],
      ['missing claims', () => new JwtService({ secret: SECRET }).signAsync({ foo: 'bar' })],
    ])('%s -> reason invalid, never throws', async (_label, makeToken) => {
      const { service } = setup();
      await expect(service.verify(await makeToken())).resolves.toEqual({
        ok: false,
        reason: 'invalid',
      });
    });
  });
});
