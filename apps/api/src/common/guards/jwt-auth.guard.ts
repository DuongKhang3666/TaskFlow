import { type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { IS_PUBLIC_KEY } from '../decorators/public';
import { AppError } from '../errors/app-error';
import type { AuthUser } from '../http/request-context';

/**
 * Global guard (APP_GUARD, registered by AuthModule): every HTTP route needs a valid access token
 * unless the handler or controller is marked `@Public()`. Missing, malformed, badly signed or
 * expired tokens all answer `401 UNAUTHORIZED`.
 *
 * Socket.IO authenticates in its own handshake (spec 9.1), so non-HTTP contexts pass through.
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  override canActivate(context: ExecutionContext): boolean | Promise<boolean> {
    if (context.getType() !== 'http') {
      return true;
    }
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }
    return super.canActivate(context) as Promise<boolean>;
  }

  override handleRequest<TUser = AuthUser>(err: unknown, user: TUser | false | null): TUser {
    if (err || !user) {
      throw AppError.unauthorized();
    }
    return user;
  }
}
