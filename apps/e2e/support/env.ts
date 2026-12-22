/**
 * Everything the suite needs to run the built app, overridable so it can run next to a dev server.
 * The values are public test values (the same ones CI uses), never real credentials.
 */
export const API_PORT = Number(process.env.E2E_API_PORT ?? 3000);
export const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 4173);
export const WEB_URL = `http://localhost:${WEB_PORT}`;
export const API_URL = `http://localhost:${API_PORT}`;

export const DEMO_EMAIL = process.env.DEMO_USER_EMAIL ?? 'an@taskflow.test';

const databaseUrl =
  process.env.E2E_DATABASE_URL ??
  process.env.DATABASE_URL ??
  'postgresql://taskflow:taskflow@localhost:5432/taskflow_e2e';

// The seed deletes users and the suite fills the database: never point it at a dev database.
if (!/(e2e|test)/i.test(new URL(databaseUrl).pathname)) {
  throw new Error('The e2e database name must contain "e2e" or "test".');
}

const HIGH_LIMIT = '10000';

/** Environment of the API process. Empty strings keep a local `apps/api/.env` from leaking in. */
export const apiEnv: Record<string, string> = {
  NODE_ENV: 'test',
  PORT: String(API_PORT),
  DATABASE_URL: databaseUrl,
  WEB_URL,
  CORS_ORIGINS: WEB_URL,
  JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET ?? 'ci-only-secret-at-least-32-characters-long',
  COOKIE_SECURE: 'false',
  DEMO_MODE: 'true',
  DEMO_USER_EMAIL: DEMO_EMAIL,
  SEED_DEMO_PASSWORD: process.env.SEED_DEMO_PASSWORD ?? 'Ci-e2e-password-1',
  THROTTLE_REGISTER_PER_MIN: HIGH_LIMIT,
  THROTTLE_LOGIN_PER_MIN: HIGH_LIMIT,
  THROTTLE_REFRESH_PER_MIN: HIGH_LIMIT,
  THROTTLE_DEMO_LOGIN_PER_MIN: HIGH_LIMIT,
  THROTTLE_INVITE_PER_MIN: HIGH_LIMIT,
  GOOGLE_CLIENT_ID: '',
  GOOGLE_CLIENT_SECRET: '',
  CLOUDINARY_CLOUD_NAME: '',
  CLOUDINARY_API_KEY: '',
  CLOUDINARY_API_SECRET: '',
  MAIL_ENABLED: 'false',
  REDIS_URL: process.env.REDIS_URL ?? '',
  LOG_LEVEL: 'warn',
};
