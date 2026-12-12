import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { OriginGuard } from '../common/guards/origin.guard';
import { RateLimitGuard } from '../common/guards/rate-limit.guard';
import { AppConfig } from '../config/app-config';
import { AccessTokenService } from './access-token.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { GoogleCallbackGuard } from './google/google-callback.guard';
import { googleStrategyProvider } from './google/google.strategy';
import { JwtStrategy } from './jwt.strategy';
import { PasswordService } from './password.service';
import { RefreshTokenCleanupService } from './refresh-token-cleanup.service';
import { RefreshTokenService } from './refresh-token.service';

/**
 * Authentication (spec 5.1-5.3, 8.3). Also registers the global JwtAuthGuard: every route of the
 * app requires a Bearer access token unless marked `@Public()`.
 */
@Module({
  imports: [
    PassportModule.register({ session: false }),
    JwtModule.registerAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        secret: config.env.JWT_ACCESS_SECRET,
        signOptions: { algorithm: 'HS256' },
        verifyOptions: { algorithms: ['HS256'] },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    PasswordService,
    RefreshTokenService,
    RefreshTokenCleanupService,
    AccessTokenService,
    AuthService,
    JwtStrategy,
    googleStrategyProvider,
    GoogleCallbackGuard,
    OriginGuard,
    RateLimitGuard,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
  ],
  // AccessTokenService.verify() is meant for the Socket.IO handshake (realtime module).
  exports: [AccessTokenService, PasswordService],
})
export class AuthModule {}
