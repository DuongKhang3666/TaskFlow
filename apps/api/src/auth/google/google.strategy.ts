import { PassportStrategy } from '@nestjs/passport';
import { type Profile, Strategy } from 'passport-google-oauth20';
import { AppConfig } from '../../config/app-config';
import { type GoogleProfile, normalizeGoogleProfile } from './google-profile';

export const GOOGLE_STRATEGY = 'google';
export const GOOGLE_SCOPES = ['openid', 'email', 'profile'];

/**
 * passport-google-oauth20 without sessions: no `state: true` option (that would need a session
 * store); the `state` value is generated, stored in the `tf_oauth_state` cookie and checked by
 * GoogleCallbackGuard (spec 5.2). Instantiated only when the three GOOGLE_* variables are set.
 */
export class GoogleStrategy extends PassportStrategy(Strategy, GOOGLE_STRATEGY) {
  constructor(config: AppConfig) {
    const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_CALLBACK_URL } = config.env;
    if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_CALLBACK_URL) {
      throw new Error('GoogleStrategy requires GOOGLE_CLIENT_ID, _SECRET and _CALLBACK_URL');
    }
    super({
      clientID: GOOGLE_CLIENT_ID,
      clientSecret: GOOGLE_CLIENT_SECRET,
      callbackURL: GOOGLE_CALLBACK_URL,
      scope: GOOGLE_SCOPES,
    });
  }

  /** The Google access/refresh tokens are not needed and are dropped here. */
  validate(_accessToken: string, _refreshToken: string, profile: Profile): GoogleProfile | null {
    return normalizeGoogleProfile(profile);
  }
}

/** Provider that registers the strategy only when Google OAuth is configured. */
export const googleStrategyProvider = {
  provide: GoogleStrategy,
  inject: [AppConfig],
  useFactory: (config: AppConfig): GoogleStrategy | null =>
    config.features.googleOAuthEnabled ? new GoogleStrategy(config) : null,
};
