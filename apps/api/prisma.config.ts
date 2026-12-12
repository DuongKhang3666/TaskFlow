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
    // Prisma runs this without a shell (no &&): compile first via the db:seed script. Same file as Docker (spec 12.3).
    seed: 'node dist/prisma/seed.js',
  },
  datasource: {
    // `prisma generate` does not need a database; migrate/seed do.
    url: process.env.DATABASE_URL ?? '',
  },
});
