import type { Server } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { AppConfig, loadAppConfig } from '../../src/config/app-config';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TestClient } from './http';

export interface CreateTestAppOptions {
  /**
   * Environment overrides on top of the pinned test environment (test/setup-env.ts), e.g.
   * `{ DEMO_MODE: 'true' }` or `{ THROTTLE_LOGIN_PER_MIN: '10' }`. A value of `undefined` removes
   * the variable.
   */
  env?: Record<string, string | undefined>;
}

export interface TestApp extends TestClient {
  app: NestExpressApplication;
  server: Server;
  prisma: PrismaService;
  config: AppConfig;
  close(): Promise<void>;
}

/**
 * Builds the real `AppModule` and applies the production HTTP pipeline (`configureApp`: prefix
 * `/api/v1`, cookie-parser, CORS, request id, exception filter), so tests hit the same stack as
 * `main.ts`. Rate limits are high by default (test/setup-env.ts).
 */
export async function createTestApp(options: CreateTestAppOptions = {}): Promise<TestApp> {
  const source: NodeJS.ProcessEnv = { ...process.env, ...options.env };
  for (const [key, value] of Object.entries(options.env ?? {})) {
    if (value === undefined) {
      delete source[key];
    }
  }
  const config = loadAppConfig(source);

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(AppConfig)
    .useValue(config)
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: false,
    logger: false,
  });
  configureApp(app);
  await app.init();

  const server = app.getHttpServer() as Server;
  return Object.assign(new TestClient(server), {
    app,
    server,
    prisma: app.get(PrismaService),
    config,
    close: () => app.close(),
  });
}
