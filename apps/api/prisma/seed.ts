/**
 * Demo seed (spec 4.9, A14). Owner: qa-docs (WP 1.8 / 3.4).
 * Compiled to dist/prisma/seed.js so the same file runs in dev (`pnpm --filter @taskflow/api db:seed`)
 * and in the Docker image (`node dist/prisma/seed.js`).
 */
import { existsSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';

async function main(): Promise<void> {
  if (existsSync('.env')) {
    process.loadEnvFile('.env');
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is required');
  }
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  try {
    await prisma.$queryRaw`SELECT 1`;
    console.log('Seed: nothing to do yet (demo data arrives in WP 1.8).');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
