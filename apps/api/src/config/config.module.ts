import { existsSync } from 'node:fs';
import { Global, Module } from '@nestjs/common';
import { AppConfig, loadAppConfig } from './app-config';

/** Loads `apps/api/.env` in dev when present (Node built-in), then validates with zod. */
function createConfig(): AppConfig {
  if (process.env.NODE_ENV !== 'test' && existsSync('.env')) {
    process.loadEnvFile('.env');
  }
  return loadAppConfig();
}

@Global()
@Module({
  providers: [{ provide: AppConfig, useFactory: createConfig }],
  exports: [AppConfig],
})
export class ConfigModule {}
