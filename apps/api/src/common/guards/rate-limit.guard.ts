import { applyDecorators, Injectable, SetMetadata, UseGuards } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
  type ThrottlerModuleOptions,
  type ThrottlerRequest,
  ThrottlerStorage,
} from '@nestjs/throttler';
import type { Env } from '../../config/env.schema';
import { AppConfig } from '../../config/app-config';

/** Per-IP limits of the auth routes (spec 10.1 S8), overridable with THROTTLE_* env vars. */
const RATE_LIMIT_ENV = {
  register: 'THROTTLE_REGISTER_PER_MIN',
  login: 'THROTTLE_LOGIN_PER_MIN',
  refresh: 'THROTTLE_REFRESH_PER_MIN',
  demoLogin: 'THROTTLE_DEMO_LOGIN_PER_MIN',
} as const satisfies Record<string, keyof Env>;

export type RateLimitName = keyof typeof RATE_LIMIT_ENV;

const RATE_LIMIT_KEY = 'taskflow:rateLimit';
const WINDOW_MS = 60_000;

/**
 * ThrottlerGuard whose limit comes from AppConfig instead of a constant, so tests and deployments
 * change thresholds through env. Over the limit: ThrottlerException (filter -> 429 RATE_LIMITED)
 * with a `Retry-After` header set by the throttler.
 */
@Injectable()
export class RateLimitGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storage: ThrottlerStorage,
    reflector: Reflector,
    private readonly config: AppConfig,
  ) {
    super(options, storage, reflector);
  }

  protected override handleRequest(requestProps: ThrottlerRequest): Promise<boolean> {
    const name = this.reflector.get<RateLimitName | undefined>(
      RATE_LIMIT_KEY,
      requestProps.context.getHandler(),
    );
    if (!name) {
      return super.handleRequest(requestProps);
    }
    return super.handleRequest({
      ...requestProps,
      limit: this.config.env[RATE_LIMIT_ENV[name]],
      ttl: WINDOW_MS,
      blockDuration: WINDOW_MS,
    });
  }
}

/** `@RateLimit('login')` - per-IP limit per minute read from THROTTLE_LOGIN_PER_MIN. */
export const RateLimit = (name: RateLimitName): MethodDecorator =>
  applyDecorators(SetMetadata(RATE_LIMIT_KEY, name), UseGuards(RateLimitGuard));
