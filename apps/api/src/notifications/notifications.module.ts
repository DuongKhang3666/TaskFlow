import { Module } from '@nestjs/common';
import { DueSoonScheduler } from './due-soon.scheduler';
import { NotificationsController } from './notifications.controller';
import { NotificationsListener } from './notifications.listener';
import { NotificationsService } from './notifications.service';

/**
 * In-app notifications (spec 5.7, 8.8): listener on domain events, DueSoonScheduler and the
 * recipient's read API. Core modules never import it; they only emit domain events.
 * `notification:created` is pushed by RealtimeListener from the `notification.created` event.
 */
@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService, NotificationsListener, DueSoonScheduler],
})
export class NotificationsModule {}
