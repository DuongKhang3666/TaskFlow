import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { AppConfig } from '../config/app-config';
import { TOKEN_CLEANUP_INTERVAL_MS } from './auth.constants';
import { RefreshTokenService } from './refresh-token.service';

/**
 * Deletes refresh tokens expired for more than 7 days, once at boot and then every 24 h
 * (spec 5.3). Disabled when NODE_ENV=test so integration tests stay deterministic; tests call
 * `runOnce()` directly.
 */
@Injectable()
export class RefreshTokenCleanupService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(RefreshTokenCleanupService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly refreshTokens: RefreshTokenService,
    private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.env.NODE_ENV === 'test') {
      return;
    }
    void this.runOnce();
    this.timer = setInterval(() => void this.runOnce(), TOKEN_CLEANUP_INTERVAL_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Never throws: a failed cleanup is logged and retried at the next tick. */
  async runOnce(now: Date = new Date()): Promise<number> {
    try {
      const deleted = await this.refreshTokens.deleteExpired(now);
      if (deleted > 0) {
        this.logger.log(`Deleted ${deleted} expired refresh token(s)`);
      }
      return deleted;
    } catch (error) {
      this.logger.error(
        'Refresh token cleanup failed',
        error instanceof Error ? error.stack : String(error),
      );
      return 0;
    }
  }
}
