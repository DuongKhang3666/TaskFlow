# Performance measurements

Targets come from spec 10.2. They are defined for a 2 vCPU / 2 GB server, **and these numbers were not taken on one**:
they come from a developer laptop, with the API, PostgreSQL and the load generator on the same machine. Read them as
"there is a wide margin on this hardware", not as a proof for a small server.

## How to run

```bash
pnpm build
docker compose --profile redis up -d
docker compose exec postgres createdb -U taskflow taskflow_bench   # once
BENCH_REDIS_URL=redis://localhost:6379/15 node scripts/bench.mjs   # without BENCH_REDIS_URL: no Redis run
```

[`scripts/bench.mjs`](../scripts/bench.mjs) starts the built API in production mode on its own port and database,
creates a board with 20 lists and 300 cards (labels, assignees, checklists, comments, five members), and then measures
each operation for 3 seconds after 30 warm-up calls, one request at a time and with 8 concurrent requests. Any answer
that is not 2xx stops the run. The last row is the time from sending a `PATCH` until a second client on the board has
the `card:updated` socket event.

## Results

2026-12-22 · Windows 11, Intel Core i5-13450HX (16 threads), 16 GiB RAM, Node 24.14.0, PostgreSQL 16 and Redis 7 in
Docker Desktop · no other test or build running · board response 164 KiB, not compressed. All times in milliseconds.

| Operation                        | Concurrency | p50 / p95 / p99 without Redis | p50 / p95 / p99 with Redis | Target p95 |
| -------------------------------- | ----------- | ----------------------------- | -------------------------- | ---------- |
| `GET /boards/:boardId`           | 1           | 7.3 / 10.2 / 23.0             | 4.0 / 5.6 / 8.9            | < 200      |
| `GET /boards/:boardId`           | 8           | 30.7 / 36.5 / 38.9            | 12.9 / 22.9 / 37.0         | < 200      |
| `GET /boards/:boardId`, changed  | 1           | 7.3 / 8.2 / 24.7              | 8.4 / 10.4 / 22.1          | < 200      |
| `POST /lists/:listId/cards`      | 1           | 7.1 / 9.0 / 10.8              | 8.2 / 9.5 / 11.1           | < 150      |
| `POST /cards/:cardId/move`       | 1           | 9.5 / 11.0 / 11.9             | 10.5 / 13.1 / 14.8         | < 150      |
| `PATCH /cards/:cardId`           | 1           | 10.1 / 11.8 / 13.9            | 10.6 / 12.2 / 14.9         | < 150      |
| `POST /lists/:listId/cards`      | 8           | 24.8 / 32.3 / 37.7            | 27.5 / 32.5 / 42.5         | < 150      |
| `POST /cards/:cardId/move`       | 8           | 26.8 / 30.5 / 32.4            | 28.6 / 34.1 / 40.3         | < 150      |
| `PATCH /cards/:cardId`           | 8           | 26.3 / 29.6 / 33.9            | 28.8 / 33.0 / 37.1         | < 150      |
| Change to socket event (`PATCH`) | 1           | 10.2 / 12.7 / 15.2            | 9.8 / 10.8 / 11.8          | < 500      |

Throughput of the board read with 8 concurrent requests: about 257 requests/s without Redis, 549 with it.

## What the numbers say

- Every operation is far inside its target on this machine.
- The Redis board cache (ADR-31) pays off for repeated reads: about twice the throughput. A read right after a change
  has to rebuild the cache and costs about 1 ms more than without Redis, and writes cost roughly 0.5 to 4 ms more (cache
  invalidation and publishing events through the adapter). With one API instance, Redis is worth it only for boards that
  are read much more often than they are written.
- Not measured: a constrained 2 vCPU host, network latency between client and server, and longer sustained load.
