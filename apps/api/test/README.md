# API integration tests

`*.e2e-spec.ts` files run the real `AppModule` (same pipeline as `main.ts`, through
`configureApp`) against a **real PostgreSQL** with Supertest. Nothing is mocked in the HTTP stack.

## Run locally

1. Start Postgres: `docker compose up -d`.
2. Create **your own** test database once (the suite truncates every table, so never point it at
   the dev database; parallel agents each use their own):

   ```sh
   docker compose exec postgres createdb -U taskflow taskflow_test_<you>
   ```

3. Build the shared package once (`pnpm build:shared`, done by `pnpm dev` / `pnpm build`), then:

   ```sh
   DATABASE_URL=postgresql://taskflow:taskflow@localhost:5432/taskflow_test_<you> pnpm api test:e2e
   # one file:
   DATABASE_URL=... pnpm api test:e2e test/auth
   ```

`DATABASE_URL` is the only variable taken from your shell. Everything else AppConfig reads is
pinned in `setup-env.ts` (JWT secret, `http://localhost:5173` origin, `NODE_ENV=test`, very high
rate limits, Google/Cloudinary off), so `apps/api/.env` and your shell cannot change the result.

## How it works

- `global-setup.ts` runs once: it **refuses to start unless the database name contains `test`**,
  checks that Postgres accepts connections (clear message otherwise) and runs
  `prisma migrate deploy`.
- Files run in band (`--runInBand`) and call `resetDb(prisma)` in `beforeEach`:
  `TRUNCATE ... RESTART IDENTITY CASCADE` on every table found in the catalog except
  `_prisma_migrations`.
- `helpers/`
  - `createTestApp({ env })` builds the app; `env` overrides config for one app (e.g.
    `{ DEMO_MODE: 'true' }`, or `{ THROTTLE_LOGIN_PER_MIN: '10' }` for the rate-limit tests).
    The returned object is also the HTTP client: `t.get/post/patch/put/delete(path, ...)` prefix
    `/api/v1` and take `{ token, cookie, origin }`. `POST /auth/*` always sends
    `Origin: http://localhost:5173` unless a test passes `origin: null` (or another origin).
  - `createUser`, `createActor` (user + valid access token, no scrypt login), `registerAndLogin`,
    `loginAs` (through `/auth/*`), `createWorkspace`, `addMember`, `createWorkspaceWithMembers`,
    `createBoardWithLists` (Prisma inserts until the boards API exists).
  - `expectError(res, status, code)` asserts the exact status and `error.code` and validates the
    body against the shared `apiErrorBodySchema`.
  - `setCookies` / `refreshSetCookie` parse `Set-Cookie` so tests can assert cookie flags.
- Tests never sleep for time-based rules: they move timestamps in the database (for example
  `revokedAt` for the 10 s refresh grace, `expiresAt` for invitation expiry).

## Adding a route to the access matrix

`access.e2e-spec.ts` is table driven. Append a row to `WORKSPACE_ROUTES` (or `CHILD_ID_ROUTES`
for board/list/card/... ids) with the expected outcome of OWNER / ADMIN / MEMBER; the 401 and
non-member 404 cases are generated.
