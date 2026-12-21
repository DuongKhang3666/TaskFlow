import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ALLOWED_MIME_TYPES, LOCALES, type AppConfigDto } from '@taskflow/shared';
import { type Env, envSchema } from './env.schema';

export interface FeatureFlags {
  /** All three GOOGLE_* variables are set. */
  googleOAuthEnabled: boolean;
  /** All three CLOUDINARY_* credentials are set. */
  attachmentsEnabled: boolean;
  demoMode: boolean;
  /** `MAIL_ENABLED=true`. */
  mailEnabled: boolean;
}

/**
 * Typed, validated configuration. Inject it by class:
 * `constructor(private readonly config: AppConfig) {}` then `this.config.env.JWT_ACCESS_SECRET`.
 */
export class AppConfig {
  readonly features: FeatureFlags;

  constructor(
    readonly env: Env,
    readonly version: string,
  ) {
    this.features = {
      googleOAuthEnabled: Boolean(
        env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_CALLBACK_URL,
      ),
      attachmentsEnabled: Boolean(
        env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET,
      ),
      demoMode: env.DEMO_MODE,
      mailEnabled: env.MAIL_ENABLED,
    };
  }

  get isProduction(): boolean {
    return this.env.NODE_ENV === 'production';
  }

  /** Body of `GET /config` (ADR-22). */
  toPublicDto(): AppConfigDto {
    return {
      googleOAuthEnabled: this.features.googleOAuthEnabled,
      attachmentsEnabled: this.features.attachmentsEnabled,
      demoMode: this.features.demoMode,
      mailEnabled: this.features.mailEnabled,
      uploadMaxBytes: this.env.UPLOAD_MAX_BYTES,
      allowedMimeTypes: [...ALLOWED_MIME_TYPES],
      locales: [...LOCALES],
    };
  }
}

function readPackageVersion(): string {
  try {
    // src/config -> apps/api/package.json; dist/config -> <app root>/package.json
    const raw = readFileSync(join(__dirname, '..', '..', 'package.json'), 'utf8');
    return (JSON.parse(raw) as { version?: string }).version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

/** Parses `source` (default: process.env) and throws a readable error listing every bad variable. */
export function loadAppConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  return new AppConfig(result.data, result.data.APP_VERSION ?? readPackageVersion());
}
