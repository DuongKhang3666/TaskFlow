#!/usr/bin/env bash
# Restores a dump made by scripts/backup-db.sh, REPLACING the content of the database.
#
# Usage:
#   scripts/restore-db.sh --file DUMP --yes-overwrite-database [options]
#
# Options:
#   --file DUMP                 pg_dump custom-format file
#   --yes-overwrite-database    required confirmation: everything written since the dump is lost
#   --compose-file FILE         default: docker-compose.prod.yml next to the scripts directory
#   --env-file FILE             passed to docker compose (not needed on a server)
#   --database NAME             default: POSTGRES_DB of the postgres container
#   -h, --help                  this text
# Environment:
#   COMPOSE_PROJECT_NAME        selects another compose project than the one named in the compose file
#
# The dump is first restored into a new database; only when that succeeded are the two swapped, so a broken
# dump leaves the current data untouched. The replaced database is kept as NAME_before_restore (until the
# next restore). The api service is stopped during the swap and started again. If the dump is older than the
# deployed release, apply the newer migrations afterwards:
#   docker compose -f docker-compose.prod.yml run --rm api npx prisma migrate deploy
set -euo pipefail

usage() {
  sed -n '2,/^set -euo/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//'
}

die() {
  echo "restore-db: $*" >&2
  exit 1
}

log() { echo "restore-db: $*" >&2; }

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE_FILE="$ROOT/docker-compose.prod.yml" ENV_FILE="" DATABASE="" FILE="" CONFIRMED=0

need_value() { [ "$#" -ge 2 ] && [ -n "$2" ] || die "option $1 needs a value"; }

while [ "$#" -gt 0 ]; do
  case "$1" in
    --file) need_value "$@"; FILE="$2"; shift 2 ;;
    --compose-file) need_value "$@"; COMPOSE_FILE="$2"; shift 2 ;;
    --env-file) need_value "$@"; ENV_FILE="$2"; shift 2 ;;
    --database) need_value "$@"; DATABASE="$2"; shift 2 ;;
    --yes-overwrite-database) CONFIRMED=1; shift ;;
    -h | --help) usage; exit 0 ;;
    *) usage >&2; die "unknown option: $1" ;;
  esac
done

[ -n "$FILE" ] || die "--file is required"
[ -f "$FILE" ] && [ -s "$FILE" ] || die "dump not found or empty: $FILE"
[ -f "$COMPOSE_FILE" ] || die "compose file not found: $COMPOSE_FILE"
[ -z "$ENV_FILE" ] || [ -f "$ENV_FILE" ] || die "env file not found: $ENV_FILE"
[ "$CONFIRMED" = "1" ] || die "refusing to overwrite the database without --yes-overwrite-database"

compose() {
  docker compose -f "$COMPOSE_FILE" ${ENV_FILE:+--env-file "$ENV_FILE"} "$@"
}

# Runs a command inside the postgres container; "$POSTGRES_USER" in the script is expanded there.
in_postgres() {
  local script="$1"
  shift
  compose exec -T postgres sh -c "$script" sh "$@"
}

# shellcheck disable=SC2016
[ -n "$DATABASE" ] || DATABASE="$(in_postgres 'printf %s "$POSTGRES_DB"' </dev/null)" ||
  die "cannot reach the postgres service (is the stack up?)"
# 40 characters leave room for the suffixes below within PostgreSQL's 63-character identifiers.
[[ "$DATABASE" =~ ^[A-Za-z0-9_]{1,40}$ ]] || die "invalid database name: $DATABASE"
case "$DATABASE" in
  postgres | template0 | template1) die "refusing to replace the system database $DATABASE" ;;
esac
incoming="${DATABASE}_restoring"
previous="${DATABASE}_before_restore"

# SQL goes through stdin to the maintenance database; every name in it was validated above.
admin_sql() {
  # shellcheck disable=SC2016
  in_postgres 'exec psql -v ON_ERROR_STOP=1 -qtA -U "$POSTGRES_USER" -d postgres' <<<"$1"
}

restart_api=0 swapping=0
cleanup() {
  # A failure between "no new connections" and the end of the swap must not leave a database closed.
  if [ "$swapping" = "1" ]; then
    local name
    for name in "$DATABASE" "$previous"; do
      admin_sql "ALTER DATABASE \"$name\" ALLOW_CONNECTIONS true;" >/dev/null 2>&1 || true
    done
  fi
  admin_sql "DROP DATABASE IF EXISTS \"$incoming\" WITH (FORCE);" >/dev/null 2>&1 || true
  if [ "$restart_api" = "1" ]; then
    log "starting the api service again"
    compose up -d --no-recreate --wait api >&2 || log "WARNING: the api service did not become healthy, check its logs"
  fi
}
trap cleanup EXIT

log "restoring $FILE into a new database"
admin_sql "DROP DATABASE IF EXISTS \"$incoming\" WITH (FORCE);
CREATE DATABASE \"$incoming\";" >/dev/null
# shellcheck disable=SC2016
in_postgres 'exec pg_restore -U "$POSTGRES_USER" -d "$1" --no-owner --exit-on-error' "$incoming" <"$FILE" ||
  die "pg_restore failed; database $DATABASE was not changed"

if [ -n "$(compose ps -q --status running api 2>/dev/null || true)" ]; then
  log "stopping the api service"
  restart_api=1
  compose stop api >&2
fi

log "swapping databases (the current one is kept as $previous)"
exists="$(admin_sql "SELECT 1 FROM pg_database WHERE datname = '$DATABASE';")"
if [ -n "$exists" ]; then
  # One transaction: both renames happen or neither does.
  admin_sql "DROP DATABASE IF EXISTS \"$previous\" WITH (FORCE);" >/dev/null
  swapping=1
  admin_sql "ALTER DATABASE \"$DATABASE\" ALLOW_CONNECTIONS false;
SELECT pg_terminate_backend(pid, 5000) FROM pg_stat_activity WHERE datname = '$DATABASE';" >/dev/null
  if ! admin_sql "BEGIN;
ALTER DATABASE \"$DATABASE\" RENAME TO \"$previous\";
ALTER DATABASE \"$incoming\" RENAME TO \"$DATABASE\";
COMMIT;" >/dev/null; then
    die "could not swap the databases; $DATABASE was not changed"
  fi
  admin_sql "ALTER DATABASE \"$previous\" ALLOW_CONNECTIONS true;" >/dev/null
  swapping=0
  log "done. To go back, restore a dump or rename $previous; drop it when you no longer need it"
else
  admin_sql "ALTER DATABASE \"$incoming\" RENAME TO \"$DATABASE\";" >/dev/null
  log "done (database $DATABASE did not exist before)"
fi
