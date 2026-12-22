// REST and real-time latency of the built API against the targets of spec 10.2. No dependencies
// of its own: Node's fetch, the Prisma CLI and socket.io-client already installed for apps/api.
//
//   pnpm build
//   docker compose exec postgres createdb -U taskflow taskflow_bench   (once)
//   node scripts/bench.mjs                                             without Redis
//   BENCH_REDIS_URL=redis://localhost:6379/15 node scripts/bench.mjs   without, then with Redis
//
// Other settings: BENCH_DATABASE_URL, BENCH_API_PORT (3200), BENCH_SECONDS per measurement (3).
// It starts its own API process (production mode) on its own database and adds its own user,
// workspace and board; nothing that is already there is read or changed.
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { cpus, release, totalmem, type } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const apiDir = fileURLToPath(new URL('../apps/api', import.meta.url));
const requireFromApi = createRequire(join(apiDir, 'package.json'));
const { io } = requireFromApi('socket.io-client');

const PORT = Number(process.env.BENCH_API_PORT ?? 3200);
const BASE = `http://127.0.0.1:${PORT}`;
const ORIGIN = 'http://localhost:4173';
const DATABASE_URL =
  process.env.BENCH_DATABASE_URL ?? 'postgresql://taskflow:taskflow@localhost:5432/taskflow_bench';
const REDIS_URL = process.env.BENCH_REDIS_URL ?? '';
const SECONDS = Number(process.env.BENCH_SECONDS ?? 3);
const CONCURRENCY = 8;
const WARMUP = 30;
const LISTS = 20;
const CARDS = 300;

if (!/(bench|test)/i.test(new URL(DATABASE_URL).pathname)) {
  throw new Error('The database name must contain "bench" or "test": the script writes to it.');
}
if (!existsSync(join(apiDir, 'dist/main.js'))) {
  throw new Error('apps/api/dist is missing: run "pnpm build" first.');
}

function print(line = '') {
  process.stdout.write(`${line}\n`);
}

function migrate() {
  const prisma = requireFromApi.resolve('prisma/build/index.js');
  const result = spawnSync(process.execPath, [prisma, 'migrate', 'deploy'], {
    cwd: apiDir,
    env: { ...process.env, DATABASE_URL },
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error(`prisma migrate deploy failed:\n${result.stdout}\n${result.stderr}`);
  }
}

async function assertPortFree() {
  const server = createServer();
  server.listen(PORT);
  await once(server, 'listening').catch(() => {
    throw new Error(`Port ${PORT} is in use: set BENCH_API_PORT to a free one.`);
  });
  server.close();
  await once(server, 'close');
}

async function startApi(redisUrl) {
  await assertPortFree();
  const child = spawn(process.execPath, ['dist/main.js'], {
    cwd: apiDir,
    stdio: ['ignore', 'ignore', 'inherit'],
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(PORT),
      DATABASE_URL,
      WEB_URL: ORIGIN,
      CORS_ORIGINS: ORIGIN,
      JWT_ACCESS_SECRET: 'bench-only-secret-at-least-32-characters-long',
      COOKIE_SECURE: 'false',
      REDIS_URL: redisUrl,
      MAIL_ENABLED: 'false',
      DEMO_MODE: 'false',
      THROTTLE_REGISTER_PER_MIN: '1000',
      THROTTLE_INVITE_PER_MIN: '1000',
      LOG_LEVEL: 'error',
    },
  });
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (child.exitCode !== null) {
      throw new Error('The API stopped while starting (see the log above).');
    }
    const healthy = await fetch(`${BASE}/api/v1/health`).then(
      (response) => response.ok,
      () => false,
    );
    if (healthy) {
      return child;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  child.kill();
  throw new Error('The API did not become healthy in 20 s.');
}

async function stopApi(child) {
  if (child.exitCode === null) {
    const exited = once(child, 'exit');
    child.kill();
    await exited;
  }
}

/** One request; throws on any status that is not 2xx, so errors never count as fast answers. */
async function call(method, path, { token, body, mutationId } = {}) {
  const response = await fetch(`${BASE}/api/v1${path}`, {
    method,
    headers: {
      Origin: ORIGIN,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(mutationId ? { 'X-Client-Mutation-Id': mutationId } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${method} ${path} -> ${response.status} ${text}`);
  }
  return text ? JSON.parse(text) : null;
}

async function register(name) {
  const { accessToken, user } = await call('POST', '/auth/register', {
    body: {
      name,
      email: `bench-${randomUUID()}@example.test`,
      password: 'Bench-password-1',
      locale: 'en',
    },
  });
  return { token: accessToken, id: user.id };
}

/** 20 lists, 300 cards with labels, assignees, checklists and comments, five members. */
async function seed() {
  const owner = await register('Bench Owner');
  const { token } = owner;
  const workspace = await call('POST', '/workspaces', { token, body: { name: 'Bench' } });
  const memberIds = [owner.id];
  for (const name of ['An', 'Binh', 'Chi', 'Dung']) {
    const member = await register(`Bench ${name}`);
    const { invitation } = await call('POST', `/workspaces/${workspace.id}/invitations`, {
      token,
      body: {
        email: (await call('GET', '/users/me', { token: member.token })).email,
        role: 'MEMBER',
      },
    });
    await call('POST', `/invitations/${invitation.id}/accept`, { token: member.token });
    memberIds.push(member.id);
  }
  const board = await call('POST', `/workspaces/${workspace.id}/boards`, {
    token,
    body: { title: 'Bench board' },
  });
  const labels = [];
  for (const [name, color] of [
    ['Bug', 'RED'],
    ['Feature', 'GREEN'],
    ['Docs', 'BLUE'],
  ]) {
    labels.push(await call('POST', `/boards/${board.id}/labels`, { token, body: { name, color } }));
  }
  const lists = [];
  for (let index = 0; index < LISTS; index += 1) {
    lists.push(
      await call('POST', `/boards/${board.id}/lists`, {
        token,
        body: { title: `List ${index + 1}` },
      }),
    );
  }
  const cardIds = new Array(CARDS);
  let next = 0;
  await Promise.all(
    lists.map(async () => {
      while (next < CARDS) {
        const index = next++;
        const card = await call('POST', `/lists/${lists[index % LISTS].id}/cards`, {
          token,
          body: { title: `Card number ${index + 1} with a title of ordinary length` },
        });
        cardIds[index] = card.id;
        if (index % 2 === 0) {
          await call('PUT', `/cards/${card.id}/labels/${labels[index % 3].id}`, { token });
        }
        if (index % 3 === 0) {
          await call('PUT', `/cards/${card.id}/assignees/${memberIds[index % 5]}`, { token });
        }
        if (index % 5 === 0) {
          await call('POST', `/cards/${card.id}/checklist`, { token, body: { title: 'Step' } });
          await call('POST', `/cards/${card.id}/comments`, { token, body: { body: 'Noted.' } });
        }
      }
    }),
  );
  return { token, boardId: board.id, listIds: lists.map((list) => list.id), cardIds };
}

async function timed(work) {
  const start = performance.now();
  await work();
  return performance.now() - start;
}

/**
 * Runs `operation(worker, i)` for SECONDS with `concurrency` workers, after a warm-up that is not
 * counted. An operation returns the milliseconds of the part that is measured.
 */
async function measure(concurrency, operation) {
  for (let i = 0; i < WARMUP; i += 1) {
    await operation(i % concurrency, i);
  }
  const samples = [];
  const until = performance.now() + SECONDS * 1000;
  let i = WARMUP;
  const started = performance.now();
  await Promise.all(
    Array.from({ length: concurrency }, async (_, worker) => {
      while (performance.now() < until) {
        samples.push(await operation(worker, i++));
      }
    }),
  );
  const elapsed = (performance.now() - started) / 1000;
  samples.sort((a, b) => a - b);
  const at = (p) => samples[Math.max(0, Math.ceil((p / 100) * samples.length) - 1)];
  return {
    n: samples.length,
    // Measured requests only: rows with an extra call per sample (cleanup, a write before a read) look slower.
    rate: samples.length / elapsed,
    p50: at(50),
    p95: at(95),
    p99: at(99),
  };
}

/** Time from sending a change until a second client has the socket event. */
async function measureRealtime({ token, boardId, cardIds }) {
  const socket = io(BASE, {
    path: '/socket.io',
    transports: ['websocket'],
    auth: { token },
    extraHeaders: { Origin: ORIGIN },
  });
  try {
    await new Promise((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
    });
    const ack = await socket.timeout(5000).emitWithAck('board:join', { boardId });
    if (!ack.ok) {
      throw new Error(`board:join failed: ${JSON.stringify(ack)}`);
    }
    const waiting = new Map();
    socket.on('card:updated', (envelope) => waiting.get(envelope.clientMutationId)?.());
    return await measure(1, async (_, i) => {
      const mutationId = randomUUID();
      const received = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('No card:updated within 5 s.')), 5000);
        waiting.set(mutationId, () => {
          clearTimeout(timer);
          resolve(performance.now());
        });
      });
      const start = performance.now();
      const [end] = await Promise.all([
        received,
        // Every title is new: saving the title a card already has changes nothing and emits no event.
        call('PATCH', `/cards/${cardIds[i % CARDS]}`, {
          token,
          mutationId,
          body: { title: `Renamed ${mutationId}` },
        }),
      ]);
      waiting.delete(mutationId);
      return end - start;
    });
  } finally {
    socket.close();
  }
}

async function run(data) {
  const { token, boardId, listIds, cardIds } = data;
  const rows = [];
  const add = async (name, target, concurrency, operation) => {
    rows.push({ name, target, concurrency, ...(await measure(concurrency, operation)) });
  };
  const getBoard = () => call('GET', `/boards/${boardId}`, { token });

  const board = await getBoard();
  const size = Buffer.byteLength(JSON.stringify(board));
  for (const concurrency of [1, CONCURRENCY]) {
    await add('GET /boards/:boardId', 200, concurrency, () => timed(getBoard));
  }
  // The same read right after a change: with Redis this is the miss that rebuilds the cache.
  await add('GET /boards/:boardId after a write', 200, 1, async (_, i) => {
    await call('PATCH', `/cards/${cardIds[i % CARDS]}`, {
      token,
      body: { title: `Edit ${randomUUID()}` },
    });
    return timed(getBoard);
  });
  for (const concurrency of [1, CONCURRENCY]) {
    // The card is deleted again (not measured), so the board keeps its 300 cards.
    await add('POST /lists/:listId/cards', 150, concurrency, async (_, i) => {
      let card;
      const ms = await timed(async () => {
        card = await call('POST', `/lists/${listIds[i % LISTS]}/cards`, {
          token,
          body: { title: `New card ${i}` },
        });
      });
      await call('DELETE', `/cards/${card.id}`, { token });
      return ms;
    });
    await add('POST /cards/:cardId/move', 150, concurrency, (worker, i) =>
      timed(() =>
        call('POST', `/cards/${cardIds[(i * CONCURRENCY + worker) % CARDS]}/move`, {
          token,
          body: { listId: listIds[(i + worker) % LISTS], afterCardId: null },
        }),
      ),
    );
    await add('PATCH /cards/:cardId', 150, concurrency, (worker, i) =>
      timed(() =>
        call('PATCH', `/cards/${cardIds[(i * CONCURRENCY + worker) % CARDS]}`, {
          token,
          body: { title: `Title ${randomUUID()}` },
        }),
      ),
    );
  }
  rows.push({
    name: 'Change to socket event (PATCH card)',
    target: 500,
    concurrency: 1,
    ...(await measureRealtime(data)),
  });
  return { rows, size };
}

function report(label, { rows, size }) {
  print(`\n### ${label} (board response ${(size / 1024).toFixed(0)} KiB)\n`);
  print(
    '| Operation | Concurrency | Samples | measured/s | p50 ms | p95 ms | p99 ms | Target p95 ms |',
  );
  print('|---|---|---|---|---|---|---|---|');
  for (const row of rows) {
    const ms = [row.p50, row.p95, row.p99].map((value) => value.toFixed(1)).join(' | ');
    print(
      `| ${row.name} | ${row.concurrency} | ${row.n} | ${row.rate.toFixed(0)} | ${ms} | ${row.target} |`,
    );
  }
}

migrate();
print(
  `${type()} ${release()}, ${cpus()[0].model.trim()} (${cpus().length} threads), ` +
    `${Math.round(totalmem() / 2 ** 30)} GiB RAM, Node ${process.versions.node}, ` +
    `${new Date().toISOString().slice(0, 16)}Z`,
);
print(`Board: ${LISTS} lists, ${CARDS} cards. ${SECONDS} s per row after ${WARMUP} warm-up calls.`);

let data;
for (const redisUrl of REDIS_URL ? ['', REDIS_URL] : ['']) {
  const api = await startApi(redisUrl);
  try {
    data ??= await seed();
    report(redisUrl ? 'With Redis' : 'Without Redis', await run(data));
  } finally {
    await stopApi(api);
  }
}
