import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { HEADERS } from '@taskflow/shared';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { requestIdMiddleware } from './common/interceptors/request-id.middleware';
import { requestLoggerMiddleware } from './common/interceptors/request-logger.middleware';
import { AppConfig } from './config/app-config';
import { RealtimeIoAdapter } from './realtime/realtime-io.adapter';

export const GLOBAL_PREFIX = 'api/v1';

/**
 * Everything `main.ts` applies to the HTTP app. Integration tests call it too, so the test app
 * behaves exactly like production (prefix, cookies, body limit, CORS, request id).
 */
export function configureApp(app: NestExpressApplication): AppConfig {
  const config = app.get(AppConfig);

  app.set('trust proxy', config.env.TRUST_PROXY);
  app.use(requestIdMiddleware);
  app.use(requestLoggerMiddleware);
  app.use(helmet());
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '100kb' });
  app.enableCors({
    origin: config.env.CORS_ORIGINS,
    credentials: true,
    allowedHeaders: ['Authorization', 'Content-Type', HEADERS.clientMutationId, HEADERS.requestId],
    exposedHeaders: [HEADERS.requestId, HEADERS.retryAfter],
  });
  // Socket.IO CORS from CORS_ORIGINS (spec 10.1 S7); must run before app.init().
  app.useWebSocketAdapter(new RealtimeIoAdapter(app));
  app.setGlobalPrefix(GLOBAL_PREFIX);
  app.enableShutdownHooks();

  if (config.env.SWAGGER_ENABLED) {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('TaskFlow API')
        .setDescription(
          'REST API of TaskFlow. Errors use the shared format { error: { code, message, details, requestId } }.',
        )
        .setVersion(config.version)
        .addBearerAuth()
        .build(),
    );
    SwaggerModule.setup('api/docs', app, document, { jsonDocumentUrl: 'api/docs-json' });
  }
  return config;
}
