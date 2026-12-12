import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { HEADERS } from '@taskflow/shared';
import { z } from 'zod';
import { AppError } from '../errors/app-error';
import type { AppRequest } from '../http/request-context';

/** Passed to every write service method (spec 6.3). */
export interface MutationContext {
  /** From the JWT. */
  actorId: string;
  /** Header `X-Client-Mutation-Id` when it is a valid UUID, otherwise null. */
  clientMutationId: string | null;
  requestId: string;
}

const uuid = z.uuid();

export function mutationContextFromRequest(req: AppRequest): MutationContext {
  if (!req.user) {
    throw AppError.unauthorized();
  }
  const header = req.header(HEADERS.clientMutationId);
  return {
    actorId: req.user.id,
    clientMutationId: header && uuid.safeParse(header).success ? header : null,
    requestId: req.requestId,
  };
}

/** `@Mutation() ctx: MutationContext` */
export const Mutation = createParamDecorator((_data: unknown, context: ExecutionContext) =>
  mutationContextFromRequest(context.switchToHttp().getRequest<AppRequest>()),
);
