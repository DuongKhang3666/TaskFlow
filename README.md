# TaskFlow

[![CI](https://github.com/DuongKhang3666/TaskFlow/actions/workflows/ci.yml/badge.svg)](https://github.com/DuongKhang3666/TaskFlow/actions/workflows/ci.yml)
[![CD](https://github.com/DuongKhang3666/TaskFlow/actions/workflows/cd.yml/badge.svg)](https://github.com/DuongKhang3666/TaskFlow/actions/workflows/cd.yml)
![Node](https://img.shields.io/badge/node-24-339933)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

**TaskFlow is a real-time Kanban board for small teams (a mini-Trello).** Workspaces contain boards, boards contain
lists, lists contain cards. Cards have labels, assignees, due dates, comments and attachments. Every change shows up
instantly for everyone on the same board.

It is a portfolio project built to production standards: short-lived JWT with a rotating refresh token, role-based
access per workspace, Socket.IO with a domain-event architecture, a shared zod contract between web and API,
integration tests on a real PostgreSQL, and a CI/CD pipeline that deploys to a virtual VPS over SSH.

- **Real time**: drag a card in one browser and it moves in the other, with optimistic updates and rollback.
- **Roles**: OWNER / ADMIN / MEMBER per workspace; people outside a workspace get `404`, never `403`.
- **Notifications and activity log**: in-app bell (assigned, new comment, invitation, due soon) and a per-board history.
- **Bilingual UI**: Vietnamese and English, switchable live.
- **One-command demo**: the whole stack (Caddy HTTPS, web, API, PostgreSQL) runs from public images.

> The planning documents ([spec](docs/PROJECT_SPEC.md), [agent guide](docs/AGENTS.md), [progress log](docs/PROGRESS.md))
> are written in Vietnamese. Everything else (code, API messages, this README) is English.

## Contents

[Demo media](#demo-media) · [Run the demo](#run-the-demo-one-command) · [Local development](#local-development) ·
[Architecture](#architecture) · [Data model](#data-model) · [CI/CD](#cicd-and-the-fake-vps) ·
[Skills and where to find them](#skills-and-where-to-find-them) · [Tests and quality](#tests-and-quality) ·
[Security](#security-highlights) · [API docs](#api-docs) · [Decisions](#architecture-decisions) ·
[Repository layout](#repository-layout)

## Demo media

Two browsers side by side: An (OWNER) on the left, Binh (MEMBER) on the right, both on the board "Sprint 12 - Web" of
the seeded demo. How they were made: [docs/media/RECORDING.md](docs/media/RECORDING.md).

**Drag a card, the other browser follows (R2)**

![An drags "Login page" from Todo to Doing; Binh's board shows the move at once](docs/media/r2-drag-sync.gif)

**Live comment and notification (R5)**

![An comments on a card assigned to Binh; the comment, the counter and Binh's bell update live](docs/media/r5-comment-notification.gif)

**Language switch per user (R13)**

![An switches to English; Binh keeps Vietnamese](docs/media/r13-language-switch.gif)

| Board                                                             | Card modal                                                                      |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| ![Board with labels, due dates and avatars](docs/media/board.png) | ![Card modal with labels, description and a comment](docs/media/card-modal.png) |

| Notifications                                               | Swagger UI                                                                 |
| ----------------------------------------------------------- | -------------------------------------------------------------------------- |
| ![Notification bell dropdown](docs/media/notifications.png) | ![Swagger UI with the card move endpoint expanded](docs/media/swagger.png) |

![GitHub Actions: green CI runs, each followed by the CD rehearsal](docs/media/ci-cd-pipeline.png)

## Run the demo (one command)

Requirements: Docker with Compose v2. The images are public on GHCR
(`ghcr.io/duongkhang3666/taskflow-api` and `taskflow-web`), so nothing is built locally.
[`.env.demo`](.env.demo) holds non-secret demo values only.

```bash
git clone https://github.com/DuongKhang3666/TaskFlow.git && cd TaskFlow

# 1. start Caddy (web), API and PostgreSQL
docker compose -f docker-compose.prod.yml --env-file .env.demo up -d
# 2. create the schema
docker compose -f docker-compose.prod.yml --env-file .env.demo run --rm api npx prisma migrate deploy
# 3. load the demo workspace (safe to run again: it recreates the demo data)
docker compose -f docker-compose.prod.yml --env-file .env.demo run --rm api node dist/prisma/seed.js
```

Open **https://localhost** and click "Try the demo account" (or log in with `an@taskflow.test` /
`Demo12345`, the `SEED_DEMO_PASSWORD` of `.env.demo`). The seed creates the workspace "TaskFlow Demo" with two boards
and about 30 cards with labels, due dates, assignees and comments. Other accounts: `binh@`, `chi@`, `dung@taskflow.test`
(same password); use two browsers to see the real-time sync.

**Certificate warning.** With `DOMAIN=localhost` Caddy signs the certificate with its own internal CA, so the browser
warns once. Either accept the warning, or trust the CA:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.demo cp web:/data/caddy/pki/authorities/local/root.crt ./caddy-root.crt
# then import caddy-root.crt into the operating system trust store
```

Notes: PostgreSQL is not published on the host; ports 80 and 443 must be free (override with `HTTP_PORT` /
`HTTPS_PORT`, but then `WEB_URL`, `CORS_ORIGINS` and `GOOGLE_CALLBACK_URL` in `.env.demo` must match). Google login
and file uploads need credentials and are hidden in the demo (feature flags come from `GET /api/v1/config`, ADR-22).
Swagger is enabled at https://localhost/api/docs. Stop with `docker compose -f docker-compose.prod.yml --env-file .env.demo down`
(add `-v` to also delete the database).

## Local development

Requirements: Node 24, pnpm 10.15 (`corepack enable`), Docker (for PostgreSQL).

```bash
pnpm install --frozen-lockfile
cp .env.example apps/api/.env          # fake values only; never commit apps/api/.env
docker compose up -d                   # PostgreSQL 16 only (Mailpit and Redis are opt-in compose profiles)
pnpm api db:migrate                    # prisma migrate dev
pnpm api db:seed                       # optional demo data
pnpm dev                               # shared (watch) + API + web
```

Web: http://localhost:5173 (proxies `/api` and `/socket.io` to the API on :3000). Swagger:
http://localhost:5173/api/docs when `SWAGGER_ENABLED=true` (set in `.env.example`).

| Purpose                | Command                                                                         |
| ---------------------- | ------------------------------------------------------------------------------- |
| Lint / format          | `pnpm lint` (zero warnings) / `pnpm format`, check only: `pnpm format:check`    |
| Typecheck              | `pnpm typecheck` (builds `@taskflow/shared` first, includes the i18n key check) |
| Unit tests             | `pnpm test` (API only: `pnpm api test`; web: `pnpm web test`)                   |
| Integration tests      | `pnpm api test:e2e` (needs PostgreSQL, see below)                               |
| Coverage with the gate | `pnpm api test:cov`, `pnpm --filter @taskflow/shared test:cov`                  |
| Build                  | `pnpm build`                                                                    |
| Full gate before a PR  | `pnpm lint && pnpm typecheck && pnpm test && pnpm build`                        |

`@taskflow/shared` (zod schemas, DTOs, error codes, permissions, fractional-index `position.ts`) is consumed from its
build output: after editing it run `pnpm build:shared` (`pnpm dev` watches it).

## Architecture

Same origin for everything (ADR-05): Caddy serves the SPA and proxies `/api` and `/socket.io` to the API, so the
refresh cookie is first-party and CORS stays trivial. The API never calls the gateway directly: services emit a
**domain event after the transaction commits**, and independent listeners turn it into socket events, notifications
and activity rows (ADR-09).

```mermaid
flowchart LR
  Browser["Browser<br/>React + TanStack Query"] -- "HTTPS /, /api, /socket.io" --> Caddy
  subgraph Server["docker compose (one image per service)"]
    Caddy["web: Caddy<br/>static SPA + reverse proxy"] -- "/api, /socket.io" --> API
    subgraph API["api: NestJS"]
      direction TB
      REST["REST controllers<br/>zod validation, guards, AccessService"]
      Svc["Services (Prisma transactions)"]
      Bus(["Domain events<br/>@nestjs/event-emitter"])
      L1["Realtime listener<br/>Socket.IO gateway"]
      L2["Notifications listener<br/>+ DueSoonScheduler"]
      L3["Activities listener"]
      REST --> Svc -- "after commit" --> Bus
      Bus --> L1
      Bus --> L2
      Bus --> L3
    end
    API --> PG[("PostgreSQL 16")]
  end
  API -- "upload / destroy" --> Cloud["Cloudinary"]
  API -. "OAuth 2.0" .-> Google["Google"]
  L1 -- "board:ID / user:ID rooms<br/>event + clientMutationId" --> Browser
```

Key flows:

- **Mutations use REST only**; the socket is server-to-client (ADR-10). The browser tags a request with
  `clientMutationId` and ignores the matching echo (ADR-11).
- **Drag and drop**: the client sends `afterCardId`; the server computes the fractional `position` and updates one
  row (ADR-06/07). The UI updates optimistically and rolls back on error.
- **Reconnect**: after a connection loss the web app refetches the board, so a missed event is never fatal.
- **Feature flags at runtime**: `GET /api/v1/config` tells the SPA whether demo login, Google and uploads exist, so a
  single web image serves every environment (ADR-22).

## Data model

16 tables (`apps/api/prisma/schema.prisma`, a fuller ERD is in spec section 7.3). Key relations only:

```mermaid
erDiagram
  USER ||--o{ OAUTH_ACCOUNT : "links"
  USER ||--o{ REFRESH_TOKEN : "owns (rotation chain)"
  USER ||--o{ WORKSPACE_MEMBER : "joins"
  WORKSPACE ||--o{ WORKSPACE_MEMBER : "has (role)"
  WORKSPACE ||--o{ WORKSPACE_INVITATION : "invites"
  WORKSPACE ||--o{ BOARD : "contains"
  BOARD ||--o{ LIST : "contains"
  BOARD ||--o{ CARD : "denormalised board_id"
  BOARD ||--o{ LABEL : "defines"
  LIST ||--o{ CARD : "orders by position"
  CARD ||--o{ CARD_ASSIGNEE : "assigned to"
  USER ||--o{ CARD_ASSIGNEE : "assignee"
  CARD ||--o{ CARD_LABEL : "tagged"
  LABEL ||--o{ CARD_LABEL : "tag"
  CARD ||--o{ COMMENT : "discussed in"
  USER ||--o{ COMMENT : "writes"
  CARD ||--o{ ATTACHMENT : "has files"
  USER ||--o{ NOTIFICATION : "receives"
  WORKSPACE |o--o{ NOTIFICATION : "scope"
  BOARD ||--o{ ACTIVITY : "history"
  WORKSPACE ||--o{ ACTIVITY : "scope"
  CARD ||--o{ ACTIVITY : "about (nullable)"
```

Highlights: `position` columns are base62 strings (`COLLATE "C"`) for fractional indexing; cascades go down the
tree (workspace to attachments), while actor and creator references use `SET NULL` so history survives user deletion;
refresh tokens store only a hash and point to the token that replaced them.

## CI/CD and the fake VPS

[`ci.yml`](.github/workflows/ci.yml) runs on pull requests and on `main`: lint, typecheck, build, unit and integration
tests on PostgreSQL 16 with the 70 % coverage gate, and a no-push Docker build of both images.
[`cd.yml`](.github/workflows/cd.yml) starts after a green CI run on `main`. There is no real server yet, so the
pipeline rehearses the whole deployment on a **fake VPS**: a privileged `docker:dind` container with OpenSSH
([`infra/fake-vps`](infra/fake-vps)) that receives the release through the same
[`scripts/deploy.sh`](scripts/deploy.sh) a real VPS would use (ADR-23).

```mermaid
flowchart TD
  Push["push to main"] --> CI["CI: lint, typecheck, build,<br/>unit + e2e tests, coverage gate, docker build"]
  CI -- "success" --> Meta["CD: resolve tag (git SHA)"]
  Meta --> Pub["Publish api + web images<br/>to GHCR (:SHA and :latest)"]
  Pub --> Fake
  subgraph Rehearsal["Deploy rehearsal on the runner"]
    Fake["fake VPS container<br/>(docker:dind + sshd)"]
    Dep["scripts/deploy.sh over SSH<br/>upload compose + .env, pull images,<br/>prisma migrate deploy, up -d, seed"]
    Health{"health check<br/>/api/v1/health"}
    Roll["rollback to .previous_tag<br/>(previous compose + .env), exit 1"]
    Smoke["scripts/smoke.sh<br/>register, board, move cards, delete"]
    Fake --> Dep --> Health
    Health -- "fails" --> Roll
    Health -- "ok" --> Smoke
  end
  Smoke --> Gate{"vars.DEPLOY_TARGET == vps?"}
  Gate -- "yes (switched on later)" --> VPS["same deploy.sh + smoke.sh<br/>against the real VPS"]
  Gate -- "no" --> Done["done"]
  Manual["workflow_dispatch<br/>image_tag = older SHA"] -. "redeploy / rollback" .-> Meta
```

How it behaves (from the scripts):

- Images are tagged with the git SHA and `latest`; the same image runs locally, on the fake VPS and on a real server,
  only the env file differs ([`docker-compose.prod.yml`](docker-compose.prod.yml)).
- `deploy.sh` keeps the previous compose file, `.env` and tag; a failed health check restores them and prints the last
  100 API log lines. Migrations must stay backward compatible by one version, so a rollback never needs a database
  rollback. Remote hosts require a verified `known_hosts` file (no trust on first use).
- To roll back from GitHub, run the CD workflow manually with an older `image_tag`.
- Run the rehearsal yourself: see the header of [`infra/fake-vps/docker-compose.yml`](infra/fake-vps/docker-compose.yml).
  `scripts/smoke.sh <base-url>` works against any deployment.

## Skills and where to find them

| Skill                     | How it is shown                                                                                                                                   | Code and tests                                                                                                                                                                                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authentication            | Short-lived JWT, opaque refresh token in an httpOnly cookie with rotation and **reuse detection**, Google OAuth 2.0 with account linking by email | [`auth.service.ts`](apps/api/src/auth/auth.service.ts), [`refresh-token.service.ts`](apps/api/src/auth/refresh-token.service.ts), [`google.strategy.ts`](apps/api/src/auth/google/google.strategy.ts), [`auth.e2e-spec.ts`](apps/api/test/auth.e2e-spec.ts)                           |
| Authorization             | Role per workspace plus ownership rules (card creator, comment author); `404` for outsiders                                                       | [`access.service.ts`](apps/api/src/access/access.service.ts), [`permissions.ts`](packages/shared/src/permissions.ts), [`access.e2e-spec.ts`](apps/api/test/access.e2e-spec.ts) (table-driven route matrix: a route missing from the table fails the suite)                            |
| CRUD and relational data  | 16 Prisma models: 1-n, n-n, cascades, deliberate indexes                                                                                          | [`schema.prisma`](apps/api/prisma/schema.prisma), [`migrations/`](apps/api/prisma/migrations), [`cards.service.ts`](apps/api/src/cards/cards.service.ts)                                                                                                                              |
| API design                | Versioned REST, one error format, zod shared by web and API, Swagger                                                                              | [`packages/shared/src/schemas`](packages/shared/src/schemas), [`errors.ts`](packages/shared/src/errors.ts), [`swagger.e2e-spec.ts`](apps/api/test/swagger.e2e-spec.ts)                                                                                                                |
| Real time                 | Socket.IO handshake auth, board and user rooms, events after commit, `clientMutationId` echo suppression, refetch on reconnect                    | [`realtime.gateway.ts`](apps/api/src/realtime/realtime.gateway.ts), [`realtime.listener.ts`](apps/api/src/realtime/realtime.listener.ts), [`realtime.e2e-spec.ts`](apps/api/test/realtime.e2e-spec.ts), [`apply-board-event.ts`](apps/web/src/features/realtime/apply-board-event.ts) |
| Event-driven architecture | Domain events decouple Core from Realtime, Notifications and Activities                                                                           | [`domain-events.ts`](apps/api/src/events/domain-events.ts), [`notifications.listener.ts`](apps/api/src/notifications/notifications.listener.ts), [`activities.listener.ts`](apps/api/src/activities/activities.listener.ts)                                                           |
| Modern frontend           | TanStack Query optimistic updates with rollback, dnd-kit, react-hook-form + zod, typed vi/en i18n                                                 | [`DndBoard.tsx`](apps/web/src/features/boards/dnd/DndBoard.tsx), [`use-board-mutation.ts`](apps/web/src/features/boards/use-board-mutation.ts), [`I18nProvider.tsx`](apps/web/src/i18n/I18nProvider.tsx), [`locales.test.ts`](apps/web/src/i18n/locales.test.ts)                      |
| Practical algorithm       | Fractional indexing: a drag updates one row, no mass renumbering                                                                                  | [`position.ts`](packages/shared/src/position.ts), [`position.spec.ts`](packages/shared/src/position.spec.ts)                                                                                                                                                                          |
| File upload               | Multipart to Cloudinary through the API, size and type limits, cleanup when a card is deleted                                                     | [`attachments.service.ts`](apps/api/src/attachments/attachments.service.ts), [`attachments-cleanup.listener.ts`](apps/api/src/attachments/attachments-cleanup.listener.ts), [`attachments.e2e-spec.ts`](apps/api/test/attachments.e2e-spec.ts)                                        |
| Background work           | Due-soon reminders from a timer provider, idempotent via `UPDATE ... RETURNING`                                                                   | [`due-soon.scheduler.ts`](apps/api/src/notifications/due-soon.scheduler.ts), [`due-soon.scheduler.spec.ts`](apps/api/src/notifications/due-soon.scheduler.spec.ts)                                                                                                                    |
| Testing                   | Jest unit tests, Supertest integration tests on real PostgreSQL, socket tests, Vitest for the web                                                 | [`apps/api/test`](apps/api/test) ([how it works](apps/api/test/README.md)), [`jest.config.ts`](apps/api/jest.config.ts)                                                                                                                                                               |
| DevOps                    | pnpm monorepo, multi-stage Docker, compose, Caddy HTTPS, CI, CD over SSH to a fake VPS, one-command demo                                          | [`ci.yml`](.github/workflows/ci.yml), [`cd.yml`](.github/workflows/cd.yml), [`deploy.sh`](scripts/deploy.sh), [`smoke.sh`](scripts/smoke.sh), [`apps/api/Dockerfile`](apps/api/Dockerfile), [`Caddyfile`](apps/web/Caddyfile)                                                         |

## Tests and quality

| Layer           | Tooling                          | Size (approximate)              | Command                               |
| --------------- | -------------------------------- | ------------------------------- | ------------------------------------- |
| API unit        | Jest, ts-jest                    | about 900 tests                 | `pnpm api test`                       |
| API integration | Jest, Supertest, real PostgreSQL | about 780 tests                 | `pnpm api test:e2e`                   |
| Shared package  | Jest                             | schemas, permissions, positions | `pnpm --filter @taskflow/shared test` |
| Web             | Vitest, Testing Library          | about 150 tests                 | `pnpm web test`                       |

- **Coverage gate**: 70 % lines, branches and functions on `apps/api/src/**/*.service.ts` and on `packages/shared`,
  enforced in CI; services are currently at about 98 %. Run `pnpm api test:cov`.
- **Integration tests** run the real `AppModule` with Supertest against PostgreSQL. A global setup resets a dedicated
  `*test*` database (it refuses any other name), every test starts from truncated tables, Cloudinary, mail and the
  due-soon timer are replaced by fakes, and no test touches the network. Assertions cover the exact status and
  `error.code`, cookie flags, and for sockets the `clientMutationId` and "no event when the transaction fails".
- The access matrix test is table-driven: it builds its "non-member gets 404" cases from the route list, and a route missing
  from that list fails the suite.
- Lint runs with zero warnings; `pnpm typecheck` also checks that the `vi` and `en` dictionaries have the same keys.

Run the integration tests locally (the suite truncates every table, so never point it at the dev database):

```bash
docker compose up -d
docker compose exec postgres createdb -U taskflow taskflow_test_local
DATABASE_URL=postgresql://taskflow:taskflow@localhost:5432/taskflow_test_local pnpm api test:e2e
```

## Security highlights

- **Tokens**: 15-minute access JWT kept in memory only (never `localStorage`); refresh token is opaque, stored hashed,
  sent as an httpOnly cookie, **rotated on every use**; replaying an old token revokes the whole token family
  (ADR-03/04).
- **Passwords** hashed with `crypto.scrypt` (no native dependency, ADR-16).
- **404 for non-members** so resource IDs cannot be probed (ADR-12); the workspace of a resource is always derived
  server-side through `AccessService`, never taken from the request body.
- **CSRF**: `POST /auth/*` requires an `Origin` listed in `CORS_ORIGINS`; the cookie is `SameSite=Lax` and `Secure` when `COOKIE_SECURE` is set
  ([`auth.cookies.ts`](apps/api/src/auth/auth.cookies.ts), [`origin.guard.ts`](apps/api/src/common/guards/origin.guard.ts)).
- **Rate limits** on register, login, refresh, demo login and uploads ([`rate-limit.guard.ts`](apps/api/src/common/guards/rate-limit.guard.ts), [`upload-rate-limit.guard.ts`](apps/api/src/attachments/upload-rate-limit.guard.ts)).
- **Validation** of every body, query and param with zod; Prisma only (the few raw queries use parameterised `$queryRaw` tagged templates, never `$queryRawUnsafe`); 5xx responses never leak stack traces;
  secrets, cookies and the `Authorization` header are never logged.
- **Edge**: Caddy sets HSTS, CSP, `nosniff`, `X-Frame-Options`; the API adds `helmet`.
- **No secrets in the repo**: `.env.example` has fake values, `.env.demo` has non-secret demo values (the API refuses
  to start with the demo JWT secret unless `WEB_URL` is localhost), CI and CD use GitHub secrets.

## API docs

Swagger UI is served at `/api/docs` when `SWAGGER_ENABLED=true` (off by default; enabled in `.env.example` and
`.env.demo`): http://localhost:5173/api/docs in development, https://localhost/api/docs in the demo. Every endpoint
documents its request schema (generated from the shared zod schemas), its responses and the common error shape:

```json
{ "error": { "code": "NOT_FOUND", "message": "...", "details": null, "requestId": "..." } }
```

Endpoints are under `/api/v1`; the socket contract is described in spec section 9.

## Architecture decisions

The full table with trade-offs is in [spec section 14](docs/PROJECT_SPEC.md) (Vietnamese).
Summary:

| ADR | Decision                                                                          |
| --- | --------------------------------------------------------------------------------- |
| 01  | pnpm monorepo: `apps/web`, `apps/api`, `packages/shared`                          |
| 02  | Shared zod schemas validate both API and web (and produce the Swagger schemas)    |
| 03  | Access token in memory, refresh token in an httpOnly cookie                       |
| 04  | Opaque refresh token stored as a hash, rotation and reuse detection per family    |
| 05  | Same origin through Caddy (`/`, `/api`, `/socket.io`)                             |
| 06  | Fractional-index string positions (`fractional-indexing`, `COLLATE "C"`)          |
| 07  | Client sends `afterCardId`; the server computes the position                      |
| 08  | Clients may generate UUIDs for new lists, cards and comments (no temp-id mapping) |
| 09  | In-process domain events emitted after commit                                     |
| 10  | All mutations through REST; the socket only pushes                                |
| 11  | `clientMutationId` to ignore echoes                                               |
| 12  | `404` instead of `403` for outsiders                                              |
| 13  | `cards.board_id` denormalised                                                     |
| 14  | Uploads go through the API to Cloudinary                                          |
| 15  | Due-soon scheduler with `setInterval` and idempotent `UPDATE ... RETURNING`       |
| 16  | `crypto.scrypt` for passwords                                                     |
| 17  | One request loads the whole board (500-card limit)                                |
| 18  | Single API instance, Socket.IO without an adapter                                 |
| 19  | Nest built-in JSON logger                                                         |
| 20  | Invitations must match the accepting user's email                                 |
| 21  | Self-written, type-checked i18n (vi/en)                                           |
| 22  | Runtime feature flags via `GET /config`: one web image for every environment      |
| 23  | Fake VPS (Docker-in-Docker + SSH) rehearses the real deployment path              |
| 24  | Activity log written by event listeners with a JSON snapshot                      |

Known limits (by design): one API instance (scaling out needs the Socket.IO Redis adapter), no public hosted demo yet
(the fake VPS stands in for it), HTTPS uses Caddy's internal CA locally.

## Repository layout

```text
apps/api        NestJS API (src/, prisma/ schema + migrations + seed, test/ integration tests)
apps/web        React + Vite SPA (feature folders, i18n, Caddyfile, Dockerfile)
packages/shared zod schemas, DTOs, error codes, permissions, position helpers, socket contract
docker/         PostgreSQL init script for development
infra/fake-vps  Docker-in-Docker "server" used by the CD rehearsal
scripts/        deploy.sh and smoke.sh (used by CD and runnable by hand)
docs/           spec, agent guide, progress log, media recording script
```

Contributing workflow and conventions (Conventional Commits, definition of done) are in [CLAUDE.md](CLAUDE.md).

## License

[MIT](LICENSE) © 2026 Nguyễn Dương Khang
