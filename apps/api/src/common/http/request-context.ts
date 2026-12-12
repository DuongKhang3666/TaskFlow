import type { Request } from 'express';

/** Shape of `request.user` set by the JWT strategy (backend-auth). */
export interface AuthUser {
  id: string;
  email: string;
}

/** Express request after `requestIdMiddleware` (and, on protected routes, the JWT guard). */
export interface AppRequest extends Request {
  requestId: string;
  user?: AuthUser;
}
