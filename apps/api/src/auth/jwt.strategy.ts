import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { AuthUser } from '../common/http/request-context';
import { AppConfig } from '../config/app-config';
import { isAccessTokenPayload } from './access-token.service';

export const JWT_STRATEGY = 'jwt';

/**
 * Verifies `Authorization: Bearer <accessToken>` (HS256 only, expiry enforced) and sets
 * `request.user = { id, email }` (shape of `AuthUser`).
 */
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, JWT_STRATEGY) {
  constructor(config: AppConfig) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: config.env.JWT_ACCESS_SECRET,
      algorithms: ['HS256'],
      ignoreExpiration: false,
    });
  }

  validate(payload: unknown): AuthUser | null {
    if (!isAccessTokenPayload(payload)) {
      return null;
    }
    return { id: payload.sub, email: payload.email };
  }
}
