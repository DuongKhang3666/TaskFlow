# TaskFlow — Project rules (loaded in every session)

## Project in 5 lines

- TaskFlow is a mini-Trello: Workspace → Board → List → Card, with comments, labels, assignees, due dates, attachments.
- Every change appears in real time for everyone on the same board (Socket.IO); in-app notifications.
- Role-based access per workspace (OWNER / ADMIN / MEMBER); non-members always get `404`.
- Portfolio project: security (JWT + rotating refresh token, Google OAuth), tests and CI/CD must be showcase quality.
- **Single source of truth: [docs/PROJECT_SPEC.md](docs/PROJECT_SPEC.md)** (scope, API/socket contract, data model, roadmap). If code and spec disagree, the spec wins until the Lead changes it.

GitHub: https://github.com/DuongKhang3666/TaskFlow (remote `origin`, default branch `main`) · GHCR images: `ghcr.io/duongkhang3666/taskflow-{api,web}` (GHCR names are lowercase).

## Locked stack (do not add frameworks; small libs allowed by spec §15.1 A1)

pnpm monorepo · Node 24 · TypeScript · **API**: NestJS, Prisma, PostgreSQL 16, zod 4, `@nestjs/event-emitter`, Socket.IO, Passport (jwt, google-oauth20), `@nestjs/throttler`, Cloudinary SDK · **Web**: React + Vite, TanStack Query, React Router, dnd-kit, react-hook-form + zod, Tailwind, socket.io-client, self-written i18n (vi/en) · **Shared**: `@taskflow/shared` (zod schemas, DTOs, error codes, permissions, `position.ts` over `fractional-indexing`) · **Tests**: Jest, ts-jest, Supertest, real Postgres, Vitest (web logic), Playwright (`apps/e2e`) · **v1.1 optional**: nodemailer, ioredis, `@socket.io/redis-adapter` · **Ops**: Docker multi-stage, docker compose, Caddy, GitHub Actions, GHCR, fake VPS (DinD + SSH).

## Commands (real, since WP 0.1 scaffold)

Versions are pinned by `pnpm-lock.yaml`: Node 24, pnpm 10.15, TypeScript 5.9, NestJS 11 (CommonJS; Nest 12 is ESM-only and breaks ts-jest), Prisma 7.10 (`prisma-client` generator, CJS, `@prisma/adapter-pg`, config in `apps/api/prisma.config.ts`), zod 4, React 19, React Router 8, Vite 8, Tailwind 4, ESLint 9 (eslint-plugin-react does not support ESLint 10 yet), Jest 30.

| Purpose                    | Command                                                                                                                |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Install                    | `pnpm install --frozen-lockfile`                                                                                       |
| First-time env             | copy `.env.example` to `apps/api/.env` (dev reads it; never commit it)                                                 |
| DB (dev)                   | `docker compose up -d` then `pnpm api db:migrate` (= `prisma migrate dev`)                                             |
| Seed                       | `pnpm api db:seed` (compiles `prisma/seed.ts` to `dist/prisma/seed.js` and runs it)                                    |
| Dev (all)                  | `pnpm dev` → web http://localhost:5173 (proxies `/api`, `/socket.io` to :3000), Swagger http://localhost:5173/api/docs |
| Lint / format              | `pnpm lint` (`--max-warnings 0`) / `pnpm format`                                                                       |
| Typecheck                  | `pnpm typecheck` (builds `@taskflow/shared` first; includes i18n key check)                                            |
| Unit tests                 | `pnpm test` (API only: `pnpm api test`; shared only: `pnpm --filter @taskflow/shared test`)                            |
| Integration tests          | `pnpm api test:e2e` (needs Postgres, `--runInBand`)                                                                    |
| Build                      | `pnpm build`                                                                                                           |
| Prisma client              | generated into `apps/api/src/generated/prisma` (gitignored) by every api script; manual: `pnpm api prisma:generate`    |
| Full gate before reporting | `pnpm lint && pnpm typecheck && pnpm test && pnpm build`                                                               |

`@taskflow/shared` is consumed from its build output (`dist/esm`, `dist/cjs`, `dist/types`): after editing it run `pnpm build:shared` (`pnpm dev` watches it).

Each worktree uses **its own test database** so parallel agents never truncate each other's data:
`docker compose exec postgres createdb -U taskflow taskflow_test_<agent>` once, then run e2e with
`DATABASE_URL=postgresql://taskflow:taskflow@localhost:5432/taskflow_test_<agent>`.

## Repository layout and ownership

Team: the **main session is the Lead** (coordinates, owns contracts, merges). 8 subagents in `.claude/agents/` (details: [docs/AGENTS.md](docs/AGENTS.md)). Subagents never call each other; all hand-offs go through the Lead. An agent edits **only** paths it owns; anything else goes into its report as a request.

| Path                                                                                                                                                                                                                                                                                                                      | Owner                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `packages/shared/**` · `apps/api/prisma/schema.prisma` + `migrations/**` · `.env.example` (**contract**)                                                                                                                                                                                                                  | Lead                   |
| Root configs (`package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, ESLint/Prettier, `.gitignore`, `.env.demo`), `CLAUDE.md`, `.claude/**`, `docs/PROJECT_SPEC.md`, `docs/AGENTS.md`, `docs/PROGRESS.md`                                                                                                           | Lead                   |
| `apps/api/src/{main.ts,app.module.ts,app.setup.ts,config,prisma,common/{errors,filters,pipes,interceptors,pagination,http,swagger},common/decorators/{mutation-context,zod-body}.ts,events,app-config,health}`, `apps/api/prisma.config.ts`, `apps/api/{package.json,tsconfig*.json,nest-cli.json}` (agents may add deps) | Lead                   |
| `apps/api/src/{auth,users}/**`, `apps/api/src/common/guards/**`, `apps/api/src/common/decorators/{current-user,public}.ts`                                                                                                                                                                                                | backend-auth           |
| `apps/api/src/{access,workspaces,boards,lists,cards,checklist,labels,comments}/**`                                                                                                                                                                                                                                        | backend-core           |
| `apps/api/src/{realtime,notifications,activities,mail,cache}/**`                                                                                                                                                                                                                                                          | realtime-notifications |
| `apps/web/src/{app,lib,components/ui,styles,i18n/*.tsx,i18n/messages.ts,i18n/error-messages.ts}`, `apps/web/src/features/{auth,workspaces,invitations}/**`, web configs (`vite.config.ts`, Tailwind)                                                                                                                      | frontend-shell         |
| `apps/web/src/features/{boards,cards,comments,notifications,search,realtime,activities}/**`                                                                                                                                                                                                                               | frontend-board         |
| `apps/api/src/attachments/**`, `apps/web/src/features/attachments/**`, `apps/*/Dockerfile`, `apps/web/Caddyfile`, `docker-compose*.yml`, `.dockerignore`, `docker/**`, `infra/**`, `scripts/**`, `.github/**`                                                                                                             | files-devops           |
| `apps/e2e/**`, `apps/api/test/**`, `apps/api/jest*.config.ts`, `apps/api/prisma/seed.ts`, `README.md`, `docs/**` (except files owned by Lead above)                                                                                                                                                                       | qa-docs                |
| Nothing (read-only + lint/test)                                                                                                                                                                                                                                                                                           | architect-reviewer     |

**Additive-only shared files** (any agent, only lines for its own feature, mention them in the report; Lead resolves conflicts):
`apps/api/src/app.module.ts` (register your module), `apps/web/src/app/router.tsx` (swap a placeholder page for yours),
`apps/web/src/i18n/locales/{vi,en}.ts` (keys under your own namespace only, always both languages),
`package.json` of the app you work in (dependencies via `pnpm --filter <pkg> add`). Colocated unit tests `*.spec.ts` belong to the owner of the code.

## Contract rules

- **Only the Lead edits** `prisma/schema.prisma` (+ migrations), `packages/shared/**`, `.env.example` (and `apps/api/src/events/domain-events.ts`).
- Need a new field, schema, DTO, error code, socket event, env var or permission? **Do not edit it and do not work around it** (no local copies of types, no `any`). Write a _contract change proposal_ in your report: file, exact change, reason, impact on other agents.
- Never trust `workspaceId`/`boardId` from the body; derive from the resource via `AccessService`. Errors use `AppError` + `ErrorCode` from shared.

## Git workflow

- Each subagent works in its **own git worktree and branch**: `<agent>/<wp>-<slug>` (e.g. `backend-auth/1.1-auth-core`). Never commit to `main`, never merge, never push, never rewrite history.
- **Conventional Commits** in English: `feat(auth): rotate refresh tokens`, `fix(board): rollback on 409`, `test(api): ...`, `docs: ...`, `chore(ci): ...`. Scopes: `shared, api, web, auth, core, realtime, noti, files, infra, ci, test, docs`. Small, focused commits.
- Flow: agent finishes → reports to Lead → Lead asks **architect-reviewer** to review the branch → fixes (same agent) → Lead merges into `main` (`--no-ff`) → Lead updates `docs/PROGRESS.md`.
- Commit everything before reporting; a worktree with uncommitted work is not "done".

## Definition of Done (every task)

1. `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` pass; API changes also pass the related `test:e2e` files on your own test DB.
2. The acceptance criteria (US-xxx) of the WP are met and named in the report; behaviour matches the spec exactly (status codes, error codes, payload shapes).
3. No blocking `TODO`/`FIXME`, no `console.log` debugging, no `any` / `@ts-ignore` without a written reason, no dead code.
4. No secrets anywhere (see below); no contract file edited.
5. Web: design tokens only (spec 6.5: `bg-surface`, `text-ink`, `bg-tone`...), never raw Tailwind palette colors; motion respects `prefers-reduced-motion`; no hard-coded UI strings (`t('key')`, keys in both `vi` and `en`), permission-based UI hides/disables only — backend still checks.
6. Work committed on your branch with Conventional Commits; report sent using your agent's template.

## Security rules (non-negotiable)

- Never commit `.env`, keys, tokens, OAuth/Cloudinary credentials, SSH keys. `.env.example` holds fake values only; `.env.demo` holds non-secret demo values only.
- Never log passwords, tokens, cookies or the `Authorization` header. 5xx responses never leak stack traces.
- Prisma only, parameterised; `$queryRawUnsafe` is forbidden. No `dangerouslySetInnerHTML`. zod validates every body/query/param.
- Access token lives in memory only (never localStorage); refresh token is an httpOnly cookie.
- If you find a secret in the tree or history: stop and tell the Lead.

## Language

- Code, identifiers, comments, commit messages, PR text, README, logs, API messages: **English**.
- UI strings: Vietnamese and English through i18n. Internal planning docs (`docs/PROJECT_SPEC.md`, `docs/AGENTS.md`, `docs/PROGRESS.md`) are in Vietnamese.
- Talk to the project owner (the user) **in Vietnamese**.

## docs/PROGRESS.md

- Updated **by the Lead only**, right after each merge into `main` (subagents put a ready-to-paste entry in their report).
- Newest entry on top: date, WP id, agent, branch + merge commit, what is done, new endpoints/events, open follow-ups, contract changes.
- Keep the "Trạng thái" table at the top in sync (WP → todo / in progress / review / done).

## Working on Windows

The owner's machine is Windows 11; shell commands in scripts and docs must also work in Git Bash. Line endings are LF (`.editorconfig` / `.gitattributes`).
