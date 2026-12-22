import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AccessModule } from './access/access.module';
import { ActivitiesModule } from './activities/activities.module';
import { AppConfigModule } from './app-config/app-config.module';
import { AttachmentsModule } from './attachments/attachments.module';
import { AuthModule } from './auth/auth.module';
import { BoardsModule } from './boards/boards.module';
import { CacheModule } from './cache/cache.module';
import { CardsModule } from './cards/cards.module';
import { ChecklistModule } from './checklist/checklist.module';
import { CommentsModule } from './comments/comments.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { ConfigModule } from './config/config.module';
import { EventsModule } from './events/events.module';
import { HealthModule } from './health/health.module';
import { LabelsModule } from './labels/labels.module';
import { ListsModule } from './lists/lists.module';
import { MailModule } from './mail/mail.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PrismaModule } from './prisma/prisma.module';
import { RealtimeModule } from './realtime/realtime.module';
import { UsersModule } from './users/users.module';
import { WorkspacesModule } from './workspaces/workspaces.module';

/**
 * Root module. Feature agents register their module in `imports` (additive-only, one line each).
 * Rate limits are applied per route with `@UseGuards(ThrottlerGuard)` + `@Throttle(...)` reading
 * the THROTTLE_* values from AppConfig (spec 10.1 S8); there is no global limit.
 */
@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    EventsModule,
    AccessModule,
    CacheModule,
    ThrottlerModule.forRoot({ throttlers: [{ name: 'default', ttl: 60_000, limit: 1_000 }] }),
    HealthModule,
    AppConfigModule,
    AuthModule,
    UsersModule,
    WorkspacesModule,
    BoardsModule,
    ListsModule,
    CardsModule,
    ChecklistModule,
    LabelsModule,
    CommentsModule,
    AttachmentsModule,
    RealtimeModule,
    NotificationsModule,
    ActivitiesModule,
    MailModule,
  ],
  providers: [{ provide: APP_FILTER, useClass: AllExceptionsFilter }],
})
export class AppModule {}
