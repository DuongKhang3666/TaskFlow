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

# ---- caddy: same release as upstream, rebuilt with a patched Go toolchain and modules ----
# The official binary lags behind Go security releases. golang:1.27-alpine brings the standard library fixes;
# the --replace lines lift vulnerable modules (drop each once the pinned Caddy release requires it itself).
# The Caddy, xcaddy and module versions below are bumped by hand: Dependabot only sees the FROM images.
FROM golang:1.27-alpine AS caddy
ENV CGO_ENABLED=0
RUN go install github.com/caddyserver/xcaddy/cmd/xcaddy@v0.4.7 \
 && xcaddy build v2.11.9 --output /out/caddy \
      --replace golang.org/x/net=golang.org/x/net@v0.64.0 \
      --replace github.com/klauspost/compress=github.com/klauspost/compress@v1.20.2

FROM caddy:2-alpine AS runtime
RUN apk upgrade --no-cache
COPY --from=caddy /out/caddy /usr/bin/caddy
COPY apps/web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv
# Fails the build when the rebuilt binary or the Caddyfile is broken. `validate` creates Caddy's internal CA,
# private keys included: it must go to a directory removed in this same layer, never to /data of the image.
# Every installation generates its own CA on first start.
RUN XDG_DATA_HOME=/tmp/validate XDG_CONFIG_HOME=/tmp/validate DOMAIN=localhost \
      caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile \
 && rm -rf /tmp/validate \
 && [ -z "$(find /data /config -type f)" ]
EXPOSE 80 443 443/udp
