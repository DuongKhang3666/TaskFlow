import { Injectable } from '@nestjs/common';
import { UserRateLimitGuard } from '../common/guards/user-rate-limit.guard';

/**
 * Invitation limit (spec S8): THROTTLE_INVITE_PER_MIN per user. With MAIL_ENABLED each invitation
 * sends an e-mail to an address the user chose, so it must not be usable to send spam.
 */
@Injectable()
export class InviteRateLimitGuard extends UserRateLimitGuard {
  protected override limitPerMinute(): number {
    return this.config.env.THROTTLE_INVITE_PER_MIN;
  }
}
