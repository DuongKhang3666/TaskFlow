import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// Dev reads apps/api/.env; Docker/CI pass real environment variables.
if (existsSync('.env')) {
  process.loadEnvFile('.env');
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    // Same compiled file as the Docker image (spec 12.3): dist/prisma/seed.js.
    seed: 'tsc -p tsconfig.seed.json && node dist/prisma/seed.js',
  },
  datasource: {
    // `prisma generate` does not need a database; migrate/seed do.
    url: process.env.DATABASE_URL ?? '',
  },
});
