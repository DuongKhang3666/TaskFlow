# TaskFlow

[![CI](https://github.com/DuongKhang3666/TaskFlow/actions/workflows/ci.yml/badge.svg)](https://github.com/DuongKhang3666/TaskFlow/actions/workflows/ci.yml)
[![CD](https://github.com/DuongKhang3666/TaskFlow/actions/workflows/cd.yml/badge.svg)](https://github.com/DuongKhang3666/TaskFlow/actions/workflows/cd.yml)
![Node](https://img.shields.io/badge/node-24-339933)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

**TaskFlow is a real-time Kanban board for small teams (a mini-Trello).** Workspaces contain boards, boards contain
lists, lists contain cards. Cards have labels, assignees, due dates, checklists, comments with `@mentions` and
attachments. Every change shows up instantly for everyone on the same board.

It is a portfolio project built to production standards: short-lived JWT with a rotating refresh token, role-based
access per workspace, Socket.IO with a domain-event architecture, a shared zod contract between web and API,
integration tests on a real PostgreSQL, browser tests with Playwright, and a CI/CD pipeline that deploys to a virtual VPS over SSH.

- **Real time**: drag a card in one browser and it moves in the other, with optimistic updates and rollback; the board
  header shows who else is looking at it.
- **Roles**: OWNER / ADMIN / MEMBER per workspace; people outside a workspace get `404`, never `403`.
- **Cards**: labels, assignees, due dates, checklist, comments with mentions, activity history.
- **Notifications**: in-app bell (assigned, mentioned, new comment, invitation, due soon); email is optional.
- **UI**: one color per list, light / dark / system theme, Vietnamese and English switchable live, keyboard drag and
  drop and shortcuts, works on a 390 px phone screen, respects "reduce motion".
- **One-command demo**: the whole stack (Caddy HTTPS, web, API, PostgreSQL) runs from public images.

> The planning documents ([spec](docs/PROJECT_SPEC.md), [agent guide](docs/AGENTS.md), [progress log](docs/PROGRESS.md))
> are written in Vietnamese. Everything else (code, API messages, this README) is English.

## Contents

[Demo media](#demo-media) · [Run the demo](#run-the-demo-one-command) · [Local development](#local-development) ·
[Architecture](#architecture) · [Data model](#data-model) · [CI/CD](#cicd-and-the-fake-vps) ·
[Skills and where to find them](#skills-and-where-to-find-them) · [Tests and quality](#tests-and-quality) ·
[Performance](#performance) · [Security](#security-highlights) · [API docs](#api-docs) · [Decisions](#architecture-decisions) ·
[Repository layout](#repository-layout)

## Demo media

Two browsers on the seeded demo: An (OWNER) on the left, Binh (MEMBER) on the right. The app captures are recorded by a
script from the production build: [docs/media/RECORDING.md](docs/media/RECORDING.md).

**One drags a card, the other sees it move and who moved it**

![An drags a card from Todo to Doing; on Binh's board it slides there with the note "Nguyen Van An just moved this here"](docs/media/r2-drag-sync.gif)

**Checklist, mention and notification, live**

![An ticks a checklist item that Binh sees at once, then mentions Binh, whose bell shows the notification](docs/media/r5-comment-notification.gif)

**Drag and drop, cards and lists**

![A card is dragged to another list, then a whole list to a new place](docs/media/drag-and-drop.gif)

**Language per user**

![An switches to English; Binh keeps Vietnamese](docs/media/r13-language-switch.gif)

| Light                                                               | Dark                                                     |
| ------------------------------------------------------------------- | -------------------------------------------------------- |
| ![Board with one color per list, light theme](docs/media/board.png) | ![The same board, dark theme](docs/media/board-dark.png) |

| Card with checklist                                                                       | Notifications                                                      |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| ![Card dialog with description, checklist, comments, due date](docs/media/card-modal.png) | ![Notification panel with a mention](docs/media/notifications.png) |

| Sign-in                                                    | Phone (390 px)                                     |
| ---------------------------------------------------------- | -------------------------------------------------- |
| ![Sign-in page with the demo button](docs/media/login.png) | ![Board and card on a phone](docs/media/phone.png) |

| Swagger UI                                                                 | CI and CD rehearsal                                            |
| -------------------------------------------------------------------------- | -------------------------------------------------------------- |
| ![Swagger UI with the card move endpoint expanded](docs/media/swagger.png) | ![Green CI runs followed by CD](docs/media/ci-cd-pipeline.png) |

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

### Optional services: Redis and email

Both are off by default and the app works without them.

- **Redis** (Socket.IO adapter for several API instances, plus a cache of the board response): set
  `REDIS_URL=redis://redis:6379`.
- **Email** (invitations, assigned, mentioned, due soon): set `MAIL_ENABLED=true`, `SMTP_HOST=mailpit`,
  `SMTP_PORT=1025`. [Mailpit](https://mailpit.axllent.org) catches the mails; nothing is delivered. Read them at
  http://127.0.0.1:8025. A real SMTP provider also needs `SMTP_USER` and `SMTP_PASS`.

Put those values in the env file (for the demo: edit `.env.demo`) and add the profiles to the first command:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.demo --profile redis --profile mail up -d
```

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

In development the same services are compose profiles of `docker-compose.yml`
(`docker compose --profile redis --profile mail up -d`); the values for `apps/api/.env` are then
`REDIS_URL=redis://localhost:6379`, `MAIL_ENABLED=true`, `SMTP_HOST=localhost`, `SMTP_PORT=1025`.

Web: http://localhost:5173 (proxies `/api` and `/socket.io` to the API on :3000). Swagger:
http://localhost:5173/api/docs when `SWAGGER_ENABLED=true` (set in `.env.example`).

| Purpose                | Command                                                                         |
| ---------------------- | ------------------------------------------------------------------------------- |
| Lint / format          | `pnpm lint` (zero warnings) / `pnpm format`, check only: `pnpm format:check`    |
| Typecheck              | `pnpm typecheck` (builds `@taskflow/shared` first, includes the i18n key check) |
| Unit tests             | `pnpm test` (API only: `pnpm api test`; web: `pnpm web test`)                   |
| Integration tests      | `pnpm api test:e2e` (needs PostgreSQL, see below)                               |
| Browser tests          | `pnpm --filter @taskflow/e2e test:e2e` (after `pnpm build`, see below)          |
| Latency benchmark      | `node scripts/bench.mjs` (see [Performance](#performance))                      |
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
      L4["Mail listener (optional)"]
      REST --> Svc -- "after commit" --> Bus
      Bus --> L1
      Bus --> L2
      Bus --> L3
      Bus --> L4
    end
    API --> PG[("PostgreSQL 16")]
    API -. "optional: adapter + board cache" .-> Redis[("Redis")]
  end
  API -- "upload / destroy" --> Cloud["Cloudinary"]
  API -. "OAuth 2.0" .-> Google["Google"]
  L4 -. "SMTP" .-> Mail["SMTP server / Mailpit"]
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

18 tables (`apps/api/prisma/schema.prisma`, a fuller ERD is in spec section 7.3). Key relations only:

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
  CARD ||--o{ CHECKLIST_ITEM : "steps"
  CARD ||--o{ COMMENT : "discussed in"
  COMMENT ||--o{ COMMENT_MENTION : "mentions"
  USER ||--o{ COMMENT_MENTION : "mentioned"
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
tests on PostgreSQL 16 and Redis with the 70 % coverage gate, the Playwright browser tests, and a no-push Docker build of
both images. [`security.yml`](.github/workflows/security.yml) runs a production dependency audit, CodeQL and a Trivy
image scan (also weekly), and [Dependabot](.github/dependabot.yml) proposes updates.
[`cd.yml`](.github/workflows/cd.yml) starts after a green CI run on `main`. There is no real server yet, so the
pipeline rehearses the whole deployment on a **fake VPS**: a privileged `docker:dind` container with OpenSSH
([`infra/fake-vps`](infra/fake-vps)) that receives the release through the same
[`scripts/deploy.sh`](scripts/deploy.sh) a real VPS would use (ADR-23).

```mermaid
flowchart TD
  Push["push to main"] --> CI["CI: lint, typecheck, build, unit, integration<br/>and browser tests, coverage gate, docker build"]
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

### Backups

[`scripts/backup-db.sh`](scripts/backup-db.sh) dumps the database through docker compose into `backups/` (ignored by git)
and keeps the last seven; [`scripts/restore-db.sh`](scripts/restore-db.sh) restores a dump after an explicit
confirmation flag, into a new database that is swapped in only when the restore succeeded. Both describe their options
with `--help`. For the demo stack:

```bash
scripts/backup-db.sh --env-file .env.demo
```

## Skills and where to find them

| Skill                     | How it is shown                                                                                                                                   | Code and tests                                                                                                                                                                                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authentication            | Short-lived JWT, opaque refresh token in an httpOnly cookie with rotation and **reuse detection**, Google OAuth 2.0 with account linking by email | [`auth.service.ts`](apps/api/src/auth/auth.service.ts), [`refresh-token.service.ts`](apps/api/src/auth/refresh-token.service.ts), [`google.strategy.ts`](apps/api/src/auth/google/google.strategy.ts), [`auth.e2e-spec.ts`](apps/api/test/auth.e2e-spec.ts)                           |
| Authorization             | Role per workspace plus ownership rules (card creator, comment author); `404` for outsiders                                                       | [`access.service.ts`](apps/api/src/access/access.service.ts), [`permissions.ts`](packages/shared/src/permissions.ts), [`access.e2e-spec.ts`](apps/api/test/access.e2e-spec.ts) (table-driven route matrix: a route missing from the table fails the suite)                            |
| CRUD and relational data  | 18 Prisma models: 1-n, n-n, cascades, deliberate indexes                                                                                          | [`schema.prisma`](apps/api/prisma/schema.prisma), [`migrations/`](apps/api/prisma/migrations), [`cards.service.ts`](apps/api/src/cards/cards.service.ts)                                                                                                                              |
| API design                | Versioned REST, one error format, zod shared by web and API, Swagger                                                                              | [`packages/shared/src/schemas`](packages/shared/src/schemas), [`errors.ts`](packages/shared/src/errors.ts), [`swagger.e2e-spec.ts`](apps/api/test/swagger.e2e-spec.ts)                                                                                                                |
| Real time                 | Socket.IO handshake auth, board and user rooms, events after commit, `clientMutationId` echo suppression, refetch on reconnect                    | [`realtime.gateway.ts`](apps/api/src/realtime/realtime.gateway.ts), [`realtime.listener.ts`](apps/api/src/realtime/realtime.listener.ts), [`realtime.e2e-spec.ts`](apps/api/test/realtime.e2e-spec.ts), [`apply-board-event.ts`](apps/web/src/features/realtime/apply-board-event.ts) |
| Event-driven architecture | Domain events decouple Core from Realtime, Notifications and Activities                                                                           | [`domain-events.ts`](apps/api/src/events/domain-events.ts), [`notifications.listener.ts`](apps/api/src/notifications/notifications.listener.ts), [`activities.listener.ts`](apps/api/src/activities/activities.listener.ts)                                                           |
| Modern frontend           | TanStack Query optimistic updates with rollback, dnd-kit, react-hook-form + zod, typed vi/en i18n                                                 | [`DndBoard.tsx`](apps/web/src/features/boards/dnd/DndBoard.tsx), [`use-board-mutation.ts`](apps/web/src/features/boards/use-board-mutation.ts), [`I18nProvider.tsx`](apps/web/src/i18n/I18nProvider.tsx), [`locales.test.ts`](apps/web/src/i18n/locales.test.ts)                      |
| Practical algorithm       | Fractional indexing: a drag updates one row, no mass renumbering                                                                                  | [`position.ts`](packages/shared/src/position.ts), [`position.spec.ts`](packages/shared/src/position.spec.ts)                                                                                                                                                                          |
| File upload               | Multipart to Cloudinary through the API, size and type limits, cleanup when a card is deleted                                                     | [`attachments.service.ts`](apps/api/src/attachments/attachments.service.ts), [`attachments-cleanup.listener.ts`](apps/api/src/attachments/attachments-cleanup.listener.ts), [`attachments.e2e-spec.ts`](apps/api/test/attachments.e2e-spec.ts)                                        |
| Background work           | Due-soon reminders from a timer provider, idempotent via `UPDATE ... RETURNING`                                                                   | [`due-soon.scheduler.ts`](apps/api/src/notifications/due-soon.scheduler.ts), [`due-soon.scheduler.spec.ts`](apps/api/src/notifications/due-soon.scheduler.spec.ts)                                                                                                                    |
| Collaboration features    | Presence, checklist, mentions with their own notification                                                                                         | [`presence.ts`](apps/api/src/realtime/presence.ts), [`checklist.service.ts`](apps/api/src/checklist/checklist.service.ts), [`checklist.e2e-spec.ts`](apps/api/test/checklist.e2e-spec.ts), [`MentionTextArea.tsx`](apps/web/src/features/comments/MentionTextArea.tsx)                |
| Scaling and caching       | Optional Redis: Socket.IO adapter and a versioned board cache that never holds permissions                                                        | [`realtime-io.adapter.ts`](apps/api/src/realtime/realtime-io.adapter.ts), [`board-cache.ts`](apps/api/src/cache/board-cache.ts), [`redis.e2e-spec.ts`](apps/api/test/redis.e2e-spec.ts)                                                                                               |
| Email                     | Optional Nodemailer mails in the recipient's language                                                                                             | [`mail.listener.ts`](apps/api/src/mail/mail.listener.ts), [`mail.e2e-spec.ts`](apps/api/test/mail.e2e-spec.ts)                                                                                                                                                                        |
| Accessibility and UI      | Own design tokens for light and dark, keyboard drag and drop, reduced motion, automated WCAG scan                                                 | [`index.css`](apps/web/src/styles/index.css), [`a11y.spec.ts`](apps/e2e/tests/a11y.spec.ts), [`reduced-motion.spec.ts`](apps/e2e/tests/reduced-motion.spec.ts), [`phone.spec.ts`](apps/e2e/tests/phone.spec.ts)                                                                       |
| Testing                   | Jest unit tests, Supertest integration tests on real PostgreSQL, socket tests, Vitest for the web, Playwright with two users in two browsers      | [`apps/api/test`](apps/api/test) ([how it works](apps/api/test/README.md)), [`jest.config.ts`](apps/api/jest.config.ts), [`collaboration.spec.ts`](apps/e2e/tests/collaboration.spec.ts)                                                                                              |
| DevOps                    | pnpm monorepo, multi-stage Docker, compose, Caddy HTTPS, CI, CD over SSH to a fake VPS, one-command demo                                          | [`ci.yml`](.github/workflows/ci.yml), [`cd.yml`](.github/workflows/cd.yml), [`deploy.sh`](scripts/deploy.sh), [`smoke.sh`](scripts/smoke.sh), [`apps/api/Dockerfile`](apps/api/Dockerfile), [`Caddyfile`](apps/web/Caddyfile)                                                         |

## Tests and quality

| Layer           | Tooling                          | Size (approximate) | Command                                |
| --------------- | -------------------------------- | ------------------ | -------------------------------------- |
| API unit        | Jest, ts-jest                    | about 1000 tests   | `pnpm api test`                        |
| API integration | Jest, Supertest, real PostgreSQL | about 870 tests    | `pnpm api test:e2e`                    |
| Shared package  | Jest                             | about 100 tests    | `pnpm --filter @taskflow/shared test`  |
| Web             | Vitest, Testing Library          | about 250 tests    | `pnpm web test`                        |
| Browser         | Playwright (Chromium), axe       | about 35 tests     | `pnpm --filter @taskflow/e2e test:e2e` |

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

Run the browser tests locally. They start the built API (port 3000) and `vite preview` (port 4173) themselves, apply
the migrations, load the demo seed, and never reuse a server that is already running:

```bash
pnpm build
pnpm --filter @taskflow/e2e exec playwright install chromium   # once
docker compose exec postgres createdb -U taskflow taskflow_e2e  # once
pnpm --filter @taskflow/e2e test:e2e
# next to a running dev server, on other ports:
E2E_API_PORT=3100 E2E_WEB_PORT=4273 pnpm --filter @taskflow/e2e test:e2e
```

They cover sign-up to demo login, drag and drop with mouse and keyboard, two users on one board (presence, moves,
checklist, mention), invitations, roles and outsiders, dark mode, reduced motion, a 390 px screen and an axe scan of the
main pages in both themes. Set `E2E_DATABASE_URL` to use another database (its name must contain `e2e` or `test`).

## Performance

On a developer laptop (not the 2 vCPU server the targets are written for), with 20 lists and 300 cards, the 95th
percentile with 8 concurrent requests and no Redis was 37 ms for loading the board (target 200 ms) and at most 33 ms for create, move
and update (target 150 ms); a change reaches a second client in about 13 ms (target 500 ms). Method, full table and the
Redis comparison: [docs/PERFORMANCE.md](docs/PERFORMANCE.md).

## Security highlights

- **Tokens**: 15-minute access JWT kept in memory only (never `localStorage`); refresh token is opaque, stored hashed,
  sent as an httpOnly cookie, **rotated on every use**; replaying an old token revokes the whole token family
  (ADR-03/04).
- **Passwords** hashed with `crypto.scrypt` (no native dependency, ADR-16).
- **404 for non-members** so resource IDs cannot be probed (ADR-12); the workspace of a resource is always derived
  server-side through `AccessService`, never taken from the request body.
- **CSRF**: `POST /auth/*` requires an `Origin` listed in `CORS_ORIGINS`; the cookie is `SameSite=Lax` and `Secure` when `COOKIE_SECURE` is set
  ([`auth.cookies.ts`](apps/api/src/auth/auth.cookies.ts), [`origin.guard.ts`](apps/api/src/common/guards/origin.guard.ts)).
- **Rate limits** on register, login, refresh, demo login, invitations and uploads ([`rate-limit.guard.ts`](apps/api/src/common/guards/rate-limit.guard.ts), [`upload-rate-limit.guard.ts`](apps/api/src/attachments/upload-rate-limit.guard.ts)).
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

| ADR | Decision                                                                           |
| --- | ---------------------------------------------------------------------------------- |
| 01  | pnpm monorepo: `apps/web`, `apps/api`, `packages/shared`                           |
| 02  | Shared zod schemas validate both API and web (and produce the Swagger schemas)     |
| 03  | Access token in memory, refresh token in an httpOnly cookie                        |
| 04  | Opaque refresh token stored as a hash, rotation and reuse detection per family     |
| 05  | Same origin through Caddy (`/`, `/api`, `/socket.io`)                              |
| 06  | Fractional-index string positions (`fractional-indexing`, `COLLATE "C"`)           |
| 07  | Client sends `afterCardId`; the server computes the position                       |
| 08  | Clients may generate UUIDs for new lists, cards and comments (no temp-id mapping)  |
| 09  | In-process domain events emitted after commit                                      |
| 10  | All mutations through REST; the socket only pushes                                 |
| 11  | `clientMutationId` to ignore echoes                                                |
| 12  | `404` instead of `403` for outsiders                                               |
| 13  | `cards.board_id` denormalised                                                      |
| 14  | Uploads go through the API to Cloudinary                                           |
| 15  | Due-soon scheduler with `setInterval` and idempotent `UPDATE ... RETURNING`        |
| 16  | `crypto.scrypt` for passwords                                                      |
| 17  | One request loads the whole board (500-card limit)                                 |
| 18  | Single API instance, Socket.IO without an adapter (by default, see 30)             |
| 19  | Nest built-in JSON logger                                                          |
| 20  | Invitations must match the accepting user's email                                  |
| 21  | Self-written, type-checked i18n (vi/en)                                            |
| 22  | Runtime feature flags via `GET /config`: one web image for every environment       |
| 23  | Fake VPS (Docker-in-Docker + SSH) rehearses the real deployment path               |
| 24  | Activity log written by event listeners with a JSON snapshot                       |
| 25  | Semantic color tokens and `data-tone` CSS variables for both themes                |
| 26  | Own animations (CSS and Web Animations API, FLIP), no animation library            |
| 27  | `checklist:changed` carries the whole checklist (at most 100 items)                |
| 28  | Mentions in a join table; the comment stays plain text `@name`                     |
| 29  | Presence is read from the sockets in the board room                                |
| 30  | Redis is optional (`REDIS_URL`): Socket.IO adapter and cache                       |
| 31  | Board cache keyed by a version that is raised after commit; permissions not cached |
| 32  | Playwright (Chromium) for the main flows                                           |

Known limits (by design): the demo runs one API instance (several need Redis), no public hosted demo yet (the fake VPS
stands in for it), HTTPS uses Caddy's internal CA locally.

## Repository layout

```text
apps/api        NestJS API (src/, prisma/ schema + migrations + seed, test/ integration tests)
apps/web        React + Vite SPA (feature folders, i18n, Caddyfile, Dockerfile)
apps/e2e        Playwright browser tests and the README media recorder
packages/shared zod schemas, DTOs, error codes, permissions, position helpers, socket contract
docker/         PostgreSQL init script for development
infra/fake-vps  Docker-in-Docker "server" used by the CD rehearsal
scripts/        deploy.sh, smoke.sh (used by CD), backup-db.sh, restore-db.sh, bench.mjs
docs/           spec, agent guide, progress log, performance, README media
```

Contributing workflow and conventions (Conventional Commits, definition of done) are in [CLAUDE.md](CLAUDE.md).

## License

[MIT](LICENSE) © 2026 Nguyễn Dương Khang
