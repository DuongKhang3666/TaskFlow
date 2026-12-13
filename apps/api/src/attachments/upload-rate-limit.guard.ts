import { Injectable } from '@nestjs/common';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
  type ThrottlerModuleOptions,
  type ThrottlerRequest,
  ThrottlerStorage,
} from '@nestjs/throttler';
import { Reflector } from '@nestjs/core';
import { AppConfig } from '../config/app-config';
import type { AppRequest } from '../common/http/request-context';

/** Upload limit (spec S8): THROTTLE_UPLOAD_PER_MIN per user, not per IP. */
@Injectable()
export class UploadRateLimitGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storage: ThrottlerStorage,
    reflector: Reflector,
    private readonly config: AppConfig,
  ) {
    super(options, storage, reflector);
  }

  protected override getTracker(req: Record<string, unknown>): Promise<string> {
    const request = req as unknown as AppRequest;
    return Promise.resolve(request.user?.id ?? request.ip ?? 'anonymous');
  }

  protected override handleRequest(requestProps: ThrottlerRequest): Promise<boolean> {
    return super.handleRequest({
      ...requestProps,
      limit: this.config.env.THROTTLE_UPLOAD_PER_MIN,
      ttl: 60_000,
      blockDuration: 60_000,
    });
  }
}
