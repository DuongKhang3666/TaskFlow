import { z } from 'zod';

/** The JWT secret committed in `.env.demo`: allowed only when WEB_URL points to localhost. */
export const DEMO_JWT_ACCESS_SECRET = 'taskflow-public-demo-secret-do-not-use-in-production';

const bool = (fallback: boolean) =>
  z
    .enum(['true', 'false', '1', '0'])
    .default(fallback ? 'true' : 'false')
    .transform((value) => value === 'true' || value === '1');

const int = (fallback: number) => z.coerce.number().int().min(0).default(fallback);

/** Empty strings in env files mean "not set". */
const optionalString = z
  .string()
  .optional()
  .transform((value) => (value === undefined || value.trim() === '' ? undefined : value.trim()));

/** Environment variables of the API (spec 12.1). Validated once at boot. */
export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']),
    PORT: int(3000),
    DATABASE_URL: z.string().min(1),
    WEB_URL: z.url(),
    CORS_ORIGINS: z
      .string()
      .min(1)
      .transform((value) =>
        value
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean),
      ),
    TRUST_PROXY: int(0),
    JWT_ACCESS_SECRET: z.string().min(32),
    JWT_ACCESS_TTL: z
      .string()
      .regex(/^\d+[smhd]$/, 'Use a duration like 15m')
      .default('15m'),
    REFRESH_TOKEN_TTL_DAYS: int(7).pipe(z.number().min(1)),
    COOKIE_SECURE: bool(false),
    GOOGLE_CLIENT_ID: optionalString,
    GOOGLE_CLIENT_SECRET: optionalString,
    GOOGLE_CALLBACK_URL: optionalString,
    CLOUDINARY_CLOUD_NAME: optionalString,
    CLOUDINARY_API_KEY: optionalString,
    CLOUDINARY_API_SECRET: optionalString,
    CLOUDINARY_FOLDER: z.string().default('taskflow-dev'),
    UPLOAD_MAX_BYTES: int(10_485_760),
    DUE_SOON_CHECK_INTERVAL_MS: int(300_000),
    DUE_SOON_WINDOW_HOURS: int(24),
    THROTTLE_REGISTER_PER_MIN: int(5),
    THROTTLE_LOGIN_PER_MIN: int(10),
    THROTTLE_REFRESH_PER_MIN: int(30),
    THROTTLE_DEMO_LOGIN_PER_MIN: int(20),
    THROTTLE_UPLOAD_PER_MIN: int(30),
    THROTTLE_INVITE_PER_MIN: int(20),
    DEMO_MODE: bool(false),
    DEMO_USER_EMAIL: z.string().trim().toLowerCase().pipe(z.email()).default('an@taskflow.test'),
    SEED_DEMO_PASSWORD: optionalString,
    SWAGGER_ENABLED: bool(false),
    LOG_LEVEL: z.enum(['error', 'warn', 'log', 'debug', 'verbose']).default('log'),
    MAIL_ENABLED: bool(false),
    SMTP_HOST: z.string().default('localhost'),
    SMTP_PORT: int(1025),
    SMTP_USER: optionalString,
    SMTP_PASS: optionalString,
    MAIL_FROM: z.string().default('TaskFlow <no-reply@taskflow.test>'),
    REDIS_URL: optionalString,
    APP_VERSION: optionalString,
  })
  .superRefine((env, ctx) => {
    const host = new URL(env.WEB_URL).hostname;
    const isLocal = host === 'localhost' || host === '127.0.0.1';
    if (env.JWT_ACCESS_SECRET === DEMO_JWT_ACCESS_SECRET && !isLocal) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_ACCESS_SECRET'],
        message: 'The public demo secret may only be used when WEB_URL is localhost',
      });
    }
    if ((env.SMTP_USER === undefined) !== (env.SMTP_PASS === undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: [env.SMTP_USER === undefined ? 'SMTP_USER' : 'SMTP_PASS'],
        message: 'SMTP_USER and SMTP_PASS must be set together',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;
