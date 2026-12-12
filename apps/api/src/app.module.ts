import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AppConfigModule } from './app-config/app-config.module';
import { AuthModule } from './auth/auth.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { ConfigModule } from './config/config.module';
import { EventsModule } from './events/events.module';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './prisma/prisma.module';
import { UsersModule } from './users/users.module';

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
    ThrottlerModule.forRoot({ throttlers: [{ name: 'default', ttl: 60_000, limit: 1_000 }] }),
    HealthModule,
    AppConfigModule,
    AuthModule,
    UsersModule,
  ],
  providers: [{ provide: APP_FILTER, useClass: AllExceptionsFilter }],
})
export class AppModule {}
