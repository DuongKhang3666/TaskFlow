import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { AppError } from '../errors/app-error';
import type { AppRequest, AuthUser } from '../http/request-context';

export function currentUserFromRequest(req: AppRequest): AuthUser {
  if (!req.user) {
    throw AppError.unauthorized();
  }
  return req.user;
}

/** `@CurrentUser() user: AuthUser` - `{ id, email }` from the verified access token. */
export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext) =>
  currentUserFromRequest(context.switchToHttp().getRequest<AppRequest>()),
);
