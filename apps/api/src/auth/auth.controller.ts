import { Controller, Get, HttpCode, Logger, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  type AuthResponse,
  ErrorCode,
  type LoginInput,
  loginSchema,
  type OAuthErrorCode,
  type RegisterInput,
  registerSchema,
} from '@taskflow/shared';
import type { Request, Response } from 'express';
import passport from 'passport';
import { ApiEmpty, ApiErrors, ApiOk, R } from '../common/swagger/api-docs';
import { Public } from '../common/decorators/public';
import { ZodBody } from '../common/decorators/zod-body';
import { AppError } from '../common/errors/app-error';
import { OriginGuard } from '../common/guards/origin.guard';
import { RateLimit } from '../common/guards/rate-limit.guard';
import { AppConfig } from '../config/app-config';
import {
  clearRefreshCookie,
  issueOAuthState,
  readRefreshCookie,
  setRefreshCookie,
} from './auth.cookies';
import { AuthService, type IssuedSession } from './auth.service';
import { GoogleCallbackGuard, type GoogleCallbackRequest } from './google/google-callback.guard';
import { GOOGLE_SCOPES, GOOGLE_STRATEGY } from './google/google.strategy';
import type { SessionMeta } from './refresh-token.service';

/** Refresh failures after which the cookie is useless and is removed (spec 5.3). */
const CLEAR_COOKIE_CODES = new Set<ErrorCode>([
  ErrorCode.REFRESH_TOKEN_INVALID,
  ErrorCode.REFRESH_TOKEN_REUSED,
]);

function sessionMeta(req: Request): SessionMeta {
  return { userAgent: req.header('user-agent') ?? null, ip: req.ip ?? null };
}

/**
 * Every `POST /auth/*` checks `Origin` against CORS_ORIGINS (403 FORBIDDEN, spec 10.1 S4, Q20):
 * refresh/logout against CSRF on the cookie, register/login/demo-login against login CSRF
 * (forcing a victim's browser into an attacker's or the demo account).
 */
@ApiTags('auth')
@Public()
@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    private readonly auth: AuthService,
    private readonly config: AppConfig,
  ) {}

  @Post('register')
  @HttpCode(201)
  @RateLimit('register')
  @UseGuards(OriginGuard)
  @ApiOk(R.auth, 201)
  @ApiErrors(
    ErrorCode.VALIDATION_ERROR,
    ErrorCode.FORBIDDEN,
    ErrorCode.EMAIL_TAKEN,
    ErrorCode.RATE_LIMITED,
  )
  @ApiOperation({ summary: 'Create an account with e-mail + password (sets tf_refresh)' })
  async register(
    @ZodBody(registerSchema) input: RegisterInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    return this.respond(res, await this.auth.register(input, sessionMeta(req)));
  }

  @Post('login')
  @HttpCode(200)
  @RateLimit('login')
  @UseGuards(OriginGuard)
  @ApiOk(R.auth)
  @ApiErrors(
    ErrorCode.VALIDATION_ERROR,
    ErrorCode.FORBIDDEN,
    ErrorCode.INVALID_CREDENTIALS,
    ErrorCode.RATE_LIMITED,
  )
  @ApiOperation({ summary: 'Log in with e-mail + password (new refresh family)' })
  async login(
    @ZodBody(loginSchema) input: LoginInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    return this.respond(res, await this.auth.login(input, sessionMeta(req)));
  }

  @Post('demo-login')
  @HttpCode(200)
  @RateLimit('demoLogin')
  @UseGuards(OriginGuard)
  @ApiOk(R.auth)
  @ApiErrors(ErrorCode.FORBIDDEN, ErrorCode.NOT_FOUND, ErrorCode.RATE_LIMITED)
  @ApiOperation({ summary: 'Log in as DEMO_USER_EMAIL (only when DEMO_MODE=true)' })
  async demoLogin(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    return this.respond(res, await this.auth.demoLogin(sessionMeta(req)));
  }

  @Post('refresh')
  @HttpCode(200)
  @RateLimit('refresh')
  @UseGuards(OriginGuard)
  @ApiOk(R.auth)
  @ApiErrors(
    ErrorCode.FORBIDDEN,
    ErrorCode.REFRESH_TOKEN_INVALID,
    ErrorCode.REFRESH_TOKEN_ROTATED,
    ErrorCode.REFRESH_TOKEN_REUSED,
    ErrorCode.RATE_LIMITED,
  )
  @ApiOperation({ summary: 'Rotate the tf_refresh cookie and get a new access token' })
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    try {
      return this.respond(res, await this.auth.refresh(readRefreshCookie(req), sessionMeta(req)));
    } catch (error) {
      if (error instanceof AppError && CLEAR_COOKIE_CODES.has(error.code)) {
        clearRefreshCookie(res, this.config);
      }
      throw error;
    }
  }

  @Post('logout')
  @HttpCode(204)
  @UseGuards(OriginGuard)
  @ApiEmpty()
  @ApiErrors(ErrorCode.FORBIDDEN)
  @ApiOperation({ summary: 'Revoke the refresh family of the cookie and clear it (idempotent)' })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(readRefreshCookie(req));
    clearRefreshCookie(res, this.config);
  }

  @Get('google')
  @ApiResponse({
    status: 302,
    description: 'Redirect to Google, or to /login?error=OAUTH_DISABLED|OAUTH_FAILED',
  })
  @ApiOperation({ summary: 'Start Google sign-in (302 to Google, or to /login?error=...)' })
  startGoogle(@Req() req: Request, @Res() res: Response): void {
    if (!this.config.features.googleOAuthEnabled) {
      this.redirectToLogin(res, 'OAUTH_DISABLED');
      return;
    }
    const state = issueOAuthState(res, this.config);
    // Synchronous: the strategy answers with a 302 to Google's consent page.
    const middleware = passport.authenticate(GOOGLE_STRATEGY, {
      session: false,
      scope: GOOGLE_SCOPES,
      state,
    }) as (req: Request, res: Response, next: (error?: unknown) => void) => void;
    middleware(req, res, () => this.redirectToLogin(res, 'OAUTH_FAILED'));
  }

  @Get('google/callback')
  @UseGuards(GoogleCallbackGuard)
  @ApiResponse({
    status: 302,
    description:
      'Redirect to /auth/callback (success) or /login?error=OAUTH_FAILED|OAUTH_EMAIL_UNVERIFIED',
  })
  @ApiOperation({ summary: 'Google redirect target: sets tf_refresh and 302 to the web app' })
  async googleCallback(@Req() req: GoogleCallbackRequest, @Res() res: Response): Promise<void> {
    const outcome = req.googleAuth;
    if (!outcome?.ok) {
      this.redirectToLogin(res, outcome?.error ?? 'OAUTH_FAILED');
      return;
    }
    try {
      const result = await this.auth.handleGoogleProfile(outcome.profile);
      if (!result.ok) {
        this.redirectToLogin(res, result.error);
        return;
      }
      const session = await this.auth.issueSession(result.user, sessionMeta(req));
      setRefreshCookie(res, this.config, session.refreshToken);
      // No token on the URL (US-AUTH-05 AC5): the web app calls POST /auth/refresh next.
      res.redirect(
        302,
        this.webUrl('/auth/callback', result.notice ? { notice: result.notice } : {}),
      );
    } catch (error) {
      this.logger.error(
        'Google sign-in failed',
        error instanceof Error ? error.stack : String(error),
      );
      this.redirectToLogin(res, 'OAUTH_FAILED');
    }
  }

  private respond(res: Response, session: IssuedSession): AuthResponse {
    setRefreshCookie(res, this.config, session.refreshToken);
    return session.body;
  }

  private redirectToLogin(res: Response, error: OAuthErrorCode): void {
    res.redirect(302, this.webUrl('/login', { error }));
  }

  /** ${WEB_URL}<path>?<query> (WEB_URL may carry a trailing slash). */
  private webUrl(path: string, query: Record<string, string>): string {
    const search = new URLSearchParams(query).toString();
    return `${this.config.env.WEB_URL.replace(/\/+$/, '')}${path}${search ? `?${search}` : ''}`;
  }
}
