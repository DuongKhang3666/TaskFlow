import { Module } from '@nestjs/common';
import { ActivitiesController } from './activities.controller';
import { ActivitiesListener } from './activities.listener';
import { ActivitiesService } from './activities.service';

/**
 * Activity log (spec 6.3, 7.2, 8.9, US-ACT-01): listener on domain events + read API. Core modules
 * never import it; they only emit domain events. `activity:created` is pushed by RealtimeListener
 * from the `activity.created` event.
 */
@Module({
  controllers: [ActivitiesController],
  providers: [ActivitiesService, ActivitiesListener],
})
export class ActivitiesModule {}
