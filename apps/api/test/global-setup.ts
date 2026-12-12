import { spawnSync } from 'node:child_process';
import { connect } from 'node:net';

/** Resolves when a TCP connection to host:port succeeds, rejects after `timeoutMs`. */
function probe(host: string, port: number, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port });
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => {
      socket.destroy();
      resolve();
    });
    socket.once('timeout', () => {
      socket.destroy();
      reject(new Error(`timed out after ${timeoutMs} ms`));
    });
    socket.once('error', (error) => {
      socket.destroy();
      reject(error);
    });
  });
}

/** Database name of a postgres URL, or null when the URL cannot be parsed. */
function databaseName(url: string): string | null {
  try {
    return decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
  } catch {
    return null;
  }
}

/**
 * Runs once before all integration test files:
 * 1. refuses to run unless the database name contains "test" (the suite truncates every table);
 * 2. checks that Postgres accepts connections (clear error otherwise);
 * 3. applies the migrations with `prisma migrate deploy`.
 */
export default async function globalSetup(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      'DATABASE_URL is not set. Run the e2e suite against your own test database, e.g.\n' +
        '  DATABASE_URL=postgresql://taskflow:taskflow@localhost:5432/taskflow_test_<you> pnpm api test:e2e',
    );
  }
  const name = databaseName(url);
  if (!name || !name.toLowerCase().includes('test')) {
    throw new Error(
      `Refusing to run integration tests against database "${name ?? '?'}": ` +
        'its name must contain "test" because every table is truncated before each test.',
    );
  }

  const { hostname, port } = new URL(url);
  try {
    await probe(hostname, Number(port || 5432), 3000);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Cannot reach PostgreSQL at ${hostname}:${port || 5432} (${reason}).\n` +
        'Start it with `docker compose up -d` and create the database once with\n' +
        `  docker compose exec postgres createdb -U taskflow ${name}`,
    );
  }

  // Run the Prisma CLI through node (no shell, works the same on Windows and Linux).
  const prismaCli = require.resolve('prisma/build/index.js');
  const result = spawnSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    cwd: __dirname.replace(/[\\/]test$/, ''),
    env: process.env,
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error(`prisma migrate deploy failed:\n${result.stdout}\n${result.stderr}`);
  }
}
