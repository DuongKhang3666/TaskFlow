#!/usr/bin/env bash
# Deploys TaskFlow to a server over SSH: the fake VPS (infra/fake-vps) or a real VPS (spec 12.6).
#
# Usage:
#   scripts/deploy.sh --host HOST --port PORT --user USER --key KEY_FILE --tag TAG [options]
#
# Required:
#   --host, --port, --user   SSH target (the fake VPS is localhost:2222, user deploy)
#   --key FILE               private SSH key
#   --tag TAG                image tag to deploy (git SHA); images are ${IMAGE_PREFIX}-api:TAG and -web:TAG
# Options:
#   --env-file FILE          upload as /opt/taskflow/.env (chmod 600); needed on the first deploy or when the
#                            configuration changes
#   --load-local             push locally built images over SSH (docker save | docker load) instead of
#                            pulling them from the registry
#   --seed                   run `node dist/prisma/seed.js` after the stack is up
#   --health-url URL         checked FROM the server with curl -fsk (default https://localhost/api/v1/health)
#   --remote-dir DIR         directory on the server (default /opt/taskflow)
#   --known-hosts FILE       known_hosts file with the server's host key; REQUIRED for every host other
#                            than localhost (no trust-on-first-use, StrictHostKeyChecking=yes)
#   -h, --help               this text
# Environment:
#   IMAGE_PREFIX             image prefix for --load-local (default: value in --env-file, else
#                            ghcr.io/duongkhang3666/taskflow)
#   REGISTRY_USER, REGISTRY_TOKEN, REGISTRY   optional registry login on the server before pulling
#                            (REGISTRY defaults to ghcr.io); the token travels over SSH stdin only and
#                            the server logs out again when the release is over
#   DEPLOY_HEALTH_RETRIES, DEPLOY_HEALTH_INTERVAL   health check attempts / seconds (defaults 20 / 3)
#
# On a failed health check the previous release (.previous_tag, with the previous compose file and .env) is
# restored, the last 100 api log lines are printed and the script exits with status 1. If only the optional
# seed fails after a healthy release, the release stays recorded and the script exits with status 2. Migrations must stay backward compatible by one version so
# that rolling the image back never needs a database rollback.
set -euo pipefail

usage() {
  sed -n '2,/^set -euo/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//'
}

die() {
  echo "deploy: $*" >&2
  exit 1
}

log() { echo "==> $*"; }

HOST="" PORT="" USER_NAME="" KEY="" TAG="" ENV_FILE="" HEALTH_URL="https://localhost/api/v1/health"
REMOTE_DIR="/opt/taskflow" KNOWN_HOSTS="" LOAD_LOCAL=0 SEED=0 REGISTRY_LOGGED_IN=0

need_value() { [ "$#" -ge 2 ] && [ -n "$2" ] || die "option $1 needs a value"; }

while [ "$#" -gt 0 ]; do
  case "$1" in
    --host) need_value "$@"; HOST="$2"; shift 2 ;;
    --port) need_value "$@"; PORT="$2"; shift 2 ;;
    --user) need_value "$@"; USER_NAME="$2"; shift 2 ;;
    --key) need_value "$@"; KEY="$2"; shift 2 ;;
    --tag) need_value "$@"; TAG="$2"; shift 2 ;;
    --env-file) need_value "$@"; ENV_FILE="$2"; shift 2 ;;
    --health-url) need_value "$@"; HEALTH_URL="$2"; shift 2 ;;
    --remote-dir) need_value "$@"; REMOTE_DIR="$2"; shift 2 ;;
    --known-hosts) need_value "$@"; KNOWN_HOSTS="$2"; shift 2 ;;
    --load-local) LOAD_LOCAL=1; shift ;;
    --seed) SEED=1; shift ;;
    -h | --help) usage; exit 0 ;;
    *) usage >&2; die "unknown option: $1" ;;
  esac
done

[ -n "$HOST" ] || die "--host is required"
[ -n "$PORT" ] || die "--port is required"
[ -n "$USER_NAME" ] || die "--user is required"
[ -n "$KEY" ] || die "--key is required"
[ -n "$TAG" ] || die "--tag is required"

# Everything below ends up in a remote shell command: accept only boring values.
[[ "$TAG" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]] || die "invalid --tag: $TAG"
[[ "$HOST" =~ ^[A-Za-z0-9._:-]+$ ]] || die "invalid --host: $HOST"
[[ "$PORT" =~ ^[0-9]+$ ]] || die "invalid --port: $PORT"
[[ "$USER_NAME" =~ ^[a-z_][a-z0-9_-]*$ ]] || die "invalid --user: $USER_NAME"
[[ "$REMOTE_DIR" =~ ^/[A-Za-z0-9_./-]+$ ]] || die "invalid --remote-dir: $REMOTE_DIR"
[[ "$HEALTH_URL" =~ ^https?://[A-Za-z0-9._:/?=\&%-]+$ ]] || die "invalid --health-url: $HEALTH_URL"
REGISTRY_NAME="${REGISTRY:-ghcr.io}"
[[ "$REGISTRY_NAME" =~ ^[a-z0-9][a-z0-9.-]*(:[0-9]+)?$ ]] || die "invalid REGISTRY: $REGISTRY_NAME"
[ -z "${REGISTRY_USER:-}" ] || [[ "$REGISTRY_USER" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]] || die "invalid REGISTRY_USER"
[ -f "$KEY" ] || die "SSH key not found: $KEY"
[ -z "$ENV_FILE" ] || [ -f "$ENV_FILE" ] || die "env file not found: $ENV_FILE"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMPOSE_FILE="$SCRIPT_DIR/../docker-compose.prod.yml"
[ -f "$COMPOSE_FILE" ] || die "docker-compose.prod.yml not found next to the scripts directory"

chmod 600 "$KEY" 2>/dev/null || true

SSH_OPTS=(-i "$KEY" -p "$PORT" -o BatchMode=yes -o IdentitiesOnly=yes -o ConnectTimeout=10
  -o ServerAliveInterval=15 -o LogLevel=ERROR)
case "$HOST" in
  localhost | 127.0.0.1 | ::1)
    # The fake VPS is rebuilt often, so its host key changes; a loopback connection cannot be intercepted.
    SSH_OPTS+=(-o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null)
    ;;
  *)
    # Real servers: the host key must come from a known_hosts file checked by a human (no TOFU).
    [ -n "$KNOWN_HOSTS" ] || die "--known-hosts FILE is required for host $HOST (create it with ssh-keyscan and verify the fingerprint)"
    [ -s "$KNOWN_HOSTS" ] || die "known_hosts file is missing or empty: $KNOWN_HOSTS"
    SSH_OPTS+=(-o StrictHostKeyChecking=yes -o "UserKnownHostsFile=$KNOWN_HOSTS")
    ;;
esac

# Callers pass only validated values; the remote shell is meant to expand nothing else.
# shellcheck disable=SC2029
remote() { ssh "${SSH_OPTS[@]}" "$USER_NAME@$HOST" "$@"; }

if [ -z "${IMAGE_PREFIX:-}" ]; then
  if [ -n "$ENV_FILE" ] && grep -q '^IMAGE_PREFIX=' "$ENV_FILE"; then
    IMAGE_PREFIX="$(grep '^IMAGE_PREFIX=' "$ENV_FILE" | tail -n 1 | cut -d= -f2- | tr -d '\r"'"'")"
  else
    IMAGE_PREFIX="ghcr.io/duongkhang3666/taskflow"
  fi
fi

log "Deploying tag $TAG to $USER_NAME@$HOST:$PORT ($REMOTE_DIR)"
remote "mkdir -p '$REMOTE_DIR'" </dev/null || die "cannot reach the server over SSH (is the fake VPS up and the key right?)"

# 1. Compose file and (optionally) the environment file. The current copies are kept as *.previous so that a
# failed release can be rolled back together with its configuration.
remote "cd '$REMOTE_DIR' && for f in docker-compose.prod.yml .env; do if [ -f \"\$f\" ]; then cp -p \"\$f\" \"\$f.previous\"; fi; done" </dev/null
log "Uploading docker-compose.prod.yml"
remote "cat > '$REMOTE_DIR/docker-compose.prod.yml'" <"$COMPOSE_FILE"
if [ -n "$ENV_FILE" ]; then
  log "Uploading env file as $REMOTE_DIR/.env (chmod 600)"
  remote "umask 077 && cat > '$REMOTE_DIR/.env.upload' && chmod 600 '$REMOTE_DIR/.env.upload' && mv '$REMOTE_DIR/.env.upload' '$REMOTE_DIR/.env'" <"$ENV_FILE"
fi
# Backup / restore tooling travels with the release (spec 12.9).
remote "mkdir -p '$REMOTE_DIR/scripts'" </dev/null
for script in backup-db.sh restore-db.sh; do
  # Upload next to the target and rename: a broken connection never leaves a truncated script behind.
  target="$REMOTE_DIR/scripts/$script"
  remote "cat > '$target.upload' && chmod 755 '$target.upload' && mv '$target.upload' '$target'" <"$SCRIPT_DIR/$script"
done
remote "test -f '$REMOTE_DIR/.env'" </dev/null || die "no $REMOTE_DIR/.env on the server: pass --env-file on the first deploy"

# 2. Images.
if [ "$LOAD_LOCAL" = "1" ]; then
  command -v gzip >/dev/null || die "gzip is required for --load-local"
  log "Loading local images ${IMAGE_PREFIX}-{api,web}:$TAG into the server"
  docker image inspect "${IMAGE_PREFIX}-api:$TAG" "${IMAGE_PREFIX}-web:$TAG" >/dev/null ||
    die "local images ${IMAGE_PREFIX}-api:$TAG / ${IMAGE_PREFIX}-web:$TAG not found; build and tag them first"
  docker save "${IMAGE_PREFIX}-api:$TAG" "${IMAGE_PREFIX}-web:$TAG" | gzip -1 | remote "gunzip | docker load"
elif [ -n "${REGISTRY_TOKEN:-}" ]; then
  [ -n "${REGISTRY_USER:-}" ] || die "REGISTRY_TOKEN is set but REGISTRY_USER is not"
  log "Logging in to $REGISTRY_NAME on the server as $REGISTRY_USER"
  printf '%s' "$REGISTRY_TOKEN" | remote "docker login '$REGISTRY_NAME' -u '$REGISTRY_USER' --password-stdin >/dev/null"
  REGISTRY_LOGGED_IN=1
fi

# 3-5. Everything else runs on the server in one SSH session. The release script is uploaded as a file (not
# piped into bash -s) because docker/npx commands inside it would otherwise swallow the rest of the script
# from stdin.
log "Running the release on the server"
retries="${DEPLOY_HEALTH_RETRIES:-20}" interval="${DEPLOY_HEALTH_INTERVAL:-3}"
[[ "$retries" =~ ^[0-9]+$ && "$interval" =~ ^[0-9]+$ ]] || die "health retries/interval must be integers"
RELEASE_SCRIPT="$(cat <<'REMOTE'
set -euo pipefail
dir="$1" tag="$2" seed="$3" health_url="$4" load_local="$5" retries="$6" interval="$7"
cd "$dir"
compose() { docker compose -f docker-compose.prod.yml "$@"; }

# Keep the release number in .env so plain `docker compose` on the server matches what is running.
set_env_tag() {
  grep -v '^IMAGE_TAG=' .env >.env.tmp || true
  printf 'IMAGE_TAG=%s\n' "$1" >>.env.tmp
  chmod 600 .env.tmp && mv .env.tmp .env
}

health_ok() {
  local attempt
  for attempt in $(seq 1 "$retries"); do
    if curl -fsk --max-time 5 "$health_url" >/dev/null 2>&1; then
      echo "health check passed (attempt $attempt/$retries)"
      return 0
    fi
    echo "health check $attempt/$retries failed, waiting ${interval}s"
    sleep "$interval"
  done
  return 1
}

# Remember what is running now (the rollback target).
if [ -f .deployed_tag ]; then cp .deployed_tag .previous_tag; else rm -f .previous_tag; fi

export IMAGE_TAG="$tag"
if [ "$load_local" != "1" ]; then
  echo "--- pulling images"
  compose pull --quiet api web
fi

echo "--- migrating database"
compose run --rm -T api npx prisma migrate deploy

echo "--- starting release $tag"
up_ok=1
compose up -d --quiet-pull --remove-orphans || up_ok=0

if [ "$up_ok" = "1" ] && health_ok; then
  # Record the release first: the optional seed must not turn a healthy release into a rollback.
  printf '%s\n' "$tag" >.deployed_tag
  set_env_tag "$tag"
  docker image prune -f >/dev/null
  echo "deployed $tag"
  if [ "$seed" = "1" ]; then
    echo "--- seeding"
    if ! compose run --rm -T api node dist/prisma/seed.js; then
      echo "release $tag is up and recorded, but the seed failed" >&2
      exit 2
    fi
  fi
  exit 0
fi

echo "!!! release $tag failed (containers started: $up_ok); rolling back" >&2
compose logs --no-color --tail 100 api >/tmp/taskflow-failed-api.log 2>&1 || true
if [ -f .previous_tag ]; then
  previous="$(cat .previous_tag)"
  echo "--- restoring $previous" >&2
  for f in docker-compose.prod.yml .env; do
    if [ -f "$f.previous" ]; then cp -p "$f.previous" "$f"; fi
  done
  export IMAGE_TAG="$previous"
  compose up -d --remove-orphans >&2 || echo "rollback: compose up failed" >&2
  if health_ok; then
    echo "rollback to $previous succeeded" >&2
  else
    echo "rollback to $previous did not become healthy either" >&2
  fi
else
  echo "no previous release recorded (first deploy): nothing to roll back to" >&2
fi
echo "--- last 100 api log lines of the failed release $tag" >&2
cat /tmp/taskflow-failed-api.log >&2
exit 1
REMOTE
)"

printf '%s\n' "$RELEASE_SCRIPT" | remote "cat > '$REMOTE_DIR/.release.sh'"
set +e
remote bash "'$REMOTE_DIR/.release.sh'" "'$REMOTE_DIR'" "'$TAG'" "'$SEED'" "'$HEALTH_URL'" "'$LOAD_LOCAL'" \
  "'$retries'" "'$interval'" </dev/null
status=$?
set -e

if [ "$REGISTRY_LOGGED_IN" = "1" ]; then
  remote "docker logout '$REGISTRY_NAME' >/dev/null" </dev/null || echo "deploy: warning: docker logout failed on the server" >&2
fi

if [ "$status" -eq 2 ]; then
  echo "deploy: release $TAG is deployed and recorded, but the seed step failed (see the log above)" >&2
  exit 2
elif [ "$status" -ne 0 ]; then
  die "release $TAG failed on the server (exit $status); see the log above"
fi
log "Deploy of $TAG finished"
