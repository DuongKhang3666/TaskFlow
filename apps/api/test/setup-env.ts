/**
 * Runs in every test file before any application module is loaded. It pins the environment
 * AppConfig reads, so the suite behaves the same on any machine and in CI (the developer's
 * shell or apps/api/.env must not change the outcome). DATABASE_URL is the only variable that
 * comes from outside.
 */
import { TEST_JWT_SECRET, TEST_ORIGIN } from './constants';

/** Very high so rate limits never interfere; the dedicated rate-limit tests lower them. */
const HIGH_LIMIT = '100000';

const fixed: Record<string, string> = {
  NODE_ENV: 'test',
  WEB_URL: TEST_ORIGIN,
  CORS_ORIGINS: TEST_ORIGIN,
  JWT_ACCESS_SECRET: TEST_JWT_SECRET,
  JWT_ACCESS_TTL: '15m',
  REFRESH_TOKEN_TTL_DAYS: '7',
  COOKIE_SECURE: 'false',
  DEMO_MODE: 'false',
  SWAGGER_ENABLED: 'false',
  LOG_LEVEL: 'error',
  MAIL_ENABLED: 'false',
  THROTTLE_REGISTER_PER_MIN: HIGH_LIMIT,
  THROTTLE_LOGIN_PER_MIN: HIGH_LIMIT,
  THROTTLE_REFRESH_PER_MIN: HIGH_LIMIT,
  THROTTLE_DEMO_LOGIN_PER_MIN: HIGH_LIMIT,
  THROTTLE_UPLOAD_PER_MIN: HIGH_LIMIT,
  THROTTLE_INVITE_PER_MIN: HIGH_LIMIT,
};
Object.assign(process.env, fixed);

// Optional integrations are off unless a test turns them on through `createTestApp({ env })`.
for (const key of [
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GOOGLE_CALLBACK_URL',
  'CLOUDINARY_CLOUD_NAME',
  'CLOUDINARY_API_KEY',
  'CLOUDINARY_API_SECRET',
  'SEED_DEMO_PASSWORD',
  'REDIS_URL',
  'SMTP_USER',
  'SMTP_PASS',
  'APP_VERSION',
]) {
  delete process.env[key];
}
