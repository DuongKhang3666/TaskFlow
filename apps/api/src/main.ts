import 'reflect-metadata';
import { ConsoleLogger, type LogLevel } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';

const LEVELS: LogLevel[] = ['fatal', 'error', 'warn', 'log', 'debug', 'verbose'];

function createLogger(): ConsoleLogger {
  const wanted = (process.env.LOG_LEVEL ?? 'log') as LogLevel;
  const index = Math.max(LEVELS.indexOf(wanted), LEVELS.indexOf('error'));
  return new ConsoleLogger({
    json: process.env.NODE_ENV === 'production',
    colors: process.env.NODE_ENV !== 'production',
    logLevels: LEVELS.slice(0, index + 1),
  });
}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: createLogger(),
    bodyParser: false,
  });
  const config = configureApp(app);
  await app.listen(config.env.PORT);
}

void bootstrap();
