# syntax=docker/dockerfile:1
# TaskFlow API image (spec 12.4). Build context = repository root:
#   docker build -f apps/api/Dockerfile -t ghcr.io/duongkhang3666/taskflow-api:dev .
# The same image runs the API (CMD), `npx prisma migrate deploy` and `node dist/prisma/seed.js`.

# ---- base: Node + openssl (Prisma schema engine needs libssl) + pnpm through corepack ----
FROM node:24-alpine AS base
RUN apk add --no-cache openssl
RUN corepack enable
WORKDIR /repo

# ---- deps: download every package into the pnpm store (cached until the lockfile changes) ----
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm fetch

# ---- build: offline install -> shared -> prisma client + api + compiled seed -> prod deploy ----
FROM deps AS build
COPY . .
RUN pnpm install --offline --frozen-lockfile --filter @taskflow/api...
RUN pnpm --filter @taskflow/shared build
RUN pnpm --filter @taskflow/api build
# `pnpm deploy` needs either `inject-workspace-packages=true` (it would turn every dev install into
# hard-linked copies and break `tsc --watch` of @taskflow/shared) or `--legacy`. We use `--legacy`:
# it still honours pnpm-lock.yaml and copies the built @taskflow/shared into /out/node_modules.
# dist/ and prisma/ are copied explicitly so the image never depends on pnpm's packlist rules.
RUN pnpm --filter @taskflow/api deploy --legacy --prod /out \
 && cd /out \
 && rm -rf dist prisma src test *.config.ts nest-cli.json tsconfig*.json Dockerfile \
 && cp -r /repo/apps/api/dist dist \
 && cp -r /repo/apps/api/prisma prisma \
 && cp /repo/apps/api/prisma.config.ts prisma.config.ts
# Slim node_modules (the Prisma CLI must stay for `migrate deploy`, but not its dev tooling): Studio UI,
# the `prisma dev` PGlite assets, react/elkjs/typescript (jiti loads prisma.config.ts), other databases'
# query compilers, type declarations, markdown and source maps. The two checks at the end fail the
# build if the CLI or the generated client can no longer load; migrate + seed + API were run on the result.
RUN cd /out/node_modules/.pnpm \
 && rm -rf @prisma+studio-core*/node_modules/@prisma/studio-core/dist/ui \
           @prisma+studio-core*/node_modules/@prisma/studio-core/dist/*.json \
           @prisma+dev@*/node_modules/@prisma/dev/dist/runtime-assets \
           @prisma+streams-local* @prisma+query-plan-executor* @electric-sql+pglite* \
           react-dom* react@* elkjs* typescript@* @types+* @visx* @microsoft+tsdoc* \
 && find prisma@*/node_modules/prisma/build @prisma+client@*/node_modules/@prisma/client/runtime -type f \
      \( -name '*sqlite*' -o -name '*mysql*' -o -name '*sqlserver*' -o -name '*cockroachdb*' \
         -o -name '*_small_*' -o -name 'studio.js' -o -name '*.mjs' \) -delete \
 && find /out/node_modules \( -name '*.map' -o -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' -o -name '*.md' \) \
      -type f -delete
RUN cd /out \
 && ./node_modules/.bin/prisma --version >/dev/null \
 && node -e "require('./dist/generated/prisma/client')"

# ---- runtime: production dependencies + compiled output only ----
FROM node:24-alpine AS runtime
# `apk upgrade`: take Alpine security fixes published after the base image was built.
RUN apk upgrade --no-cache && apk add --no-cache openssl
# No package manager at runtime: npm ships its own vulnerable copies of libraries and nothing installs
# anything here. The documented `npx prisma migrate deploy` keeps working through a minimal `npx` that only
# runs binaries installed with the app.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg \
 && printf '%s\n' '#!/bin/sh' 'bin="$1"; shift' 'exec "/app/node_modules/.bin/$bin" "$@"' >/usr/local/bin/npx \
 && chmod 755 /usr/local/bin/npx
ARG APP_VERSION=dev
ENV NODE_ENV=production \
    APP_VERSION=${APP_VERSION}
WORKDIR /app
# Root-owned and read-only for the app: the process (USER node) only needs to read its code.
COPY --from=build /out /app
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
