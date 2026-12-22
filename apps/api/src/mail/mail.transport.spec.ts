import { createTransport } from 'nodemailer';
import { type AppConfig, loadAppConfig } from '../config/app-config';
import { MailTransport } from './mail.transport';

jest.mock('nodemailer', () => ({ createTransport: jest.fn(() => ({ close: jest.fn() })) }));

function config(env: Record<string, string>): AppConfig {
  return loadAppConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://unused:unused@localhost:5432/unused',
    WEB_URL: 'http://localhost:5173',
    CORS_ORIGINS: 'http://localhost:5173',
    JWT_ACCESS_SECRET: 'mail-transport-spec-secret-0123456789abcdef',
    MAIL_ENABLED: 'true',
    ...env,
  });
}

function optionsFor(env: Record<string, string>): unknown {
  new MailTransport(config(env));
  return jest.mocked(createTransport).mock.lastCall?.[0];
}

describe('MailTransport', () => {
  beforeEach(() => jest.mocked(createTransport).mockClear());

  it('without a login (Mailpit): no auth, STARTTLS is not required', () => {
    const options = optionsFor({ SMTP_PORT: '1025' });
    expect(options).toMatchObject({ port: 1025, secure: false, requireTLS: false });
    expect(options).not.toHaveProperty('auth');
  });

  const login = { SMTP_USER: 'mailer', SMTP_PASS: 'fake-password' };

  it('with a login: never sends it over a connection that was not upgraded to TLS', () => {
    expect(optionsFor({ ...login, SMTP_PORT: '587' })).toMatchObject({
      secure: false,
      requireTLS: true,
      auth: { user: 'mailer', pass: 'fake-password' },
    });
  });

  it('with a login on port 465: TLS from the first byte', () => {
    expect(optionsFor({ ...login, SMTP_PORT: '465' })).toMatchObject({
      secure: true,
      requireTLS: false,
      auth: { user: 'mailer', pass: 'fake-password' },
    });
  });

  it('MAIL_ENABLED=false creates no pool', async () => {
    const transport = new MailTransport(config({ MAIL_ENABLED: 'false' }));
    expect(createTransport).not.toHaveBeenCalled();
    expect(transport.enabled).toBe(false);
    await expect(
      transport.send({ to: 'a@example.test', subject: 's', text: 't', html: 'h' }),
    ).resolves.toBeUndefined();
  });
});
