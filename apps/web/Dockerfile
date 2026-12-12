# syntax=docker/dockerfile:1
# TaskFlow web image (spec 12.4): Vite build served by Caddy. One image for every environment:
# feature flags come from GET /config at runtime, so there is no build-time configuration.
# Build context = repository root:
#   docker build -f apps/web/Dockerfile -t ghcr.io/duongkhang3666/taskflow-web:dev .

FROM node:24-alpine AS base
RUN corepack enable
WORKDIR /repo

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm fetch

FROM deps AS build
COPY . .
RUN pnpm install --offline --frozen-lockfile --filter @taskflow/web...
RUN pnpm --filter @taskflow/shared build
RUN pnpm --filter @taskflow/web build

FROM caddy:2-alpine AS runtime
COPY apps/web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv
EXPOSE 80 443 443/udp
