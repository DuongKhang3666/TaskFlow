import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { AppConfig } from '../../config/app-config';
import { AppError } from '../errors/app-error';

/**
 * CSRF defence in depth for every `POST /auth/*` (spec 10.1 S4, Q18, Q20): cookie-authenticated
 * refresh/logout, and register/login/demo-login against login CSRF. The `Origin` header must be
 * one of CORS_ORIGINS. Browsers always send `Origin` on POST, so a missing header is rejected as
 * well. Answers `403 FORBIDDEN`.
 */
@Injectable()
export class OriginGuard implements CanActivate {
  private readonly allowed: ReadonlySet<string>;

  constructor(config: AppConfig) {
    this.allowed = new Set(config.env.CORS_ORIGINS.map(normalizeOrigin));
  }

  canActivate(context: ExecutionContext): boolean {
    const origin = context.switchToHttp().getRequest<Request>().header('origin');
    if (!origin || !this.allowed.has(normalizeOrigin(origin))) {
      throw AppError.forbidden('Origin not allowed');
    }
    return true;
  }
}

/** `Origin` never has a path or a trailing slash; env values might. */
function normalizeOrigin(value: string): string {
  return value.trim().replace(/\/+$/, '').toLowerCase();
}
