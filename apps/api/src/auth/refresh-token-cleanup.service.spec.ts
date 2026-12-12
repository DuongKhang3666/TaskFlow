import { Logger } from '@nestjs/common';
import { loadAppConfig } from '../config/app-config';
import { TOKEN_CLEANUP_INTERVAL_MS } from './auth.constants';
import { RefreshTokenCleanupService } from './refresh-token-cleanup.service';
import type { RefreshTokenService } from './refresh-token.service';

function setup(nodeEnv: 'test' | 'production') {
  const config = loadAppConfig({
    NODE_ENV: nodeEnv,
    DATABASE_URL: 'postgresql://unused',
    WEB_URL: 'http://localhost:5173',
    CORS_ORIGINS: 'http://localhost:5173',
    JWT_ACCESS_SECRET: 'cleanup-test-secret-cleanup-test-secret-1',
  });
  const tokens = { deleteExpired: jest.fn().mockResolvedValue(2) };
  const service = new RefreshTokenCleanupService(tokens as unknown as RefreshTokenService, config);
  return { service, tokens };
}

describe('RefreshTokenCleanupService', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('runs at boot and then every 24 h', async () => {
    const { service, tokens } = setup('production');
    service.onApplicationBootstrap();
    expect(tokens.deleteExpired).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(TOKEN_CLEANUP_INTERVAL_MS);
    expect(tokens.deleteExpired).toHaveBeenCalledTimes(2);
    service.onApplicationShutdown();
    await jest.advanceTimersByTimeAsync(TOKEN_CLEANUP_INTERVAL_MS);
    expect(tokens.deleteExpired).toHaveBeenCalledTimes(2);
  });

  it('does not schedule anything when NODE_ENV=test', async () => {
    const { service, tokens } = setup('test');
    service.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(TOKEN_CLEANUP_INTERVAL_MS * 2);
    expect(tokens.deleteExpired).not.toHaveBeenCalled();
    await expect(service.runOnce()).resolves.toBe(2);
  });

  it('runOnce never throws', async () => {
    const { service, tokens } = setup('test');
    tokens.deleteExpired.mockRejectedValue(new Error('db down'));
    await expect(service.runOnce()).resolves.toBe(0);
  });
});
