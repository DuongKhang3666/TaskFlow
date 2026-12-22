import { Injectable } from '@nestjs/common';
import { UserRateLimitGuard } from '../common/guards/user-rate-limit.guard';

/** Upload limit (spec S8): THROTTLE_UPLOAD_PER_MIN per user, not per IP. */
@Injectable()
export class UploadRateLimitGuard extends UserRateLimitGuard {
  protected override limitPerMinute(): number {
    return this.config.env.THROTTLE_UPLOAD_PER_MIN;
  }
}
