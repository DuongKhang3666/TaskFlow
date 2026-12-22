import { Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
  type ThrottlerModuleOptions,
  type ThrottlerRequest,
  ThrottlerStorage,
} from '@nestjs/throttler';
import { AppConfig } from '../../config/app-config';
import type { AppRequest } from '../http/request-context';

/** A limit per minute and signed-in user, not per IP (spec S8). Subclasses pick the env variable. */
@Injectable()
export abstract class UserRateLimitGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storage: ThrottlerStorage,
    reflector: Reflector,
    protected readonly config: AppConfig,
  ) {
    super(options, storage, reflector);
  }

  protected abstract limitPerMinute(): number;

  protected override getTracker(req: Record<string, unknown>): Promise<string> {
    const request = req as unknown as AppRequest;
    return Promise.resolve(request.user?.id ?? request.ip ?? 'anonymous');
  }

  protected override handleRequest(requestProps: ThrottlerRequest): Promise<boolean> {
    return super.handleRequest({
      ...requestProps,
      limit: this.limitPerMinute(),
      ttl: 60_000,
      blockDuration: 60_000,
    });
  }
}
