import { loadAppConfig } from './app-config';
import { DEMO_JWT_ACCESS_SECRET } from './env.schema';

const base = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  WEB_URL: 'http://localhost:5173',
  CORS_ORIGINS: 'http://localhost:5173, https://localhost',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
};

describe('loadAppConfig', () => {
  it('applies defaults and splits CORS origins', () => {
    const config = loadAppConfig(base);
    expect(config.env.PORT).toBe(3000);
    expect(config.env.JWT_ACCESS_TTL).toBe('15m');
    expect(config.env.CORS_ORIGINS).toEqual(['http://localhost:5173', 'https://localhost']);
    expect(config.env.THROTTLE_LOGIN_PER_MIN).toBe(10);
  });

  it('derives feature flags from the presence of credentials', () => {
    expect(loadAppConfig(base).features).toEqual({
      googleOAuthEnabled: false,
      attachmentsEnabled: false,
      demoMode: false,
      mailEnabled: false,
    });
    const config = loadAppConfig({
      ...base,
      GOOGLE_CLIENT_ID: 'id',
      GOOGLE_CLIENT_SECRET: 'secret',
      GOOGLE_CALLBACK_URL: 'http://localhost:5173/api/v1/auth/google/callback',
      CLOUDINARY_CLOUD_NAME: 'cloud',
      CLOUDINARY_API_KEY: 'key',
      CLOUDINARY_API_SECRET: '',
      DEMO_MODE: 'true',
    });
    expect(config.features).toEqual({
      googleOAuthEnabled: true,
      attachmentsEnabled: false,
      demoMode: true,
      mailEnabled: false,
    });
  });

  it('rejects a short JWT secret and lists the variable', () => {
    expect(() => loadAppConfig({ ...base, JWT_ACCESS_SECRET: 'short' })).toThrow(
      /JWT_ACCESS_SECRET/,
    );
  });

  it('allows the demo secret only on localhost', () => {
    const demo = { ...base, JWT_ACCESS_SECRET: DEMO_JWT_ACCESS_SECRET };
    expect(() => loadAppConfig(demo)).not.toThrow();
    expect(() => loadAppConfig({ ...demo, WEB_URL: 'https://taskflow.example.com' })).toThrow(
      /demo secret/,
    );
  });

  it('takes the SMTP login only as a pair, and an empty one as none', () => {
    expect(loadAppConfig({ ...base, SMTP_USER: '', SMTP_PASS: '' }).env.SMTP_USER).toBeUndefined();
    expect(loadAppConfig({ ...base, SMTP_USER: 'u', SMTP_PASS: 'p' }).env.SMTP_PASS).toBe('p');
    expect(() => loadAppConfig({ ...base, SMTP_USER: 'u' })).toThrow(/SMTP_PASS/);
    expect(() => loadAppConfig({ ...base, SMTP_PASS: 'p' })).toThrow(/SMTP_USER/);
  });

  it('builds the public config DTO', () => {
    const dto = loadAppConfig(base).toPublicDto();
    expect(dto.locales).toEqual(['vi', 'en']);
    expect(dto.uploadMaxBytes).toBe(10_485_760);
    expect(dto.allowedMimeTypes).toContain('image/png');
  });
});
