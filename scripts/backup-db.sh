#!/usr/bin/env bash
# Dumps the TaskFlow database (pg_dump custom format) through docker compose, from the repository or from
# /opt/taskflow on a server (scripts/deploy.sh puts this script there).
#
# Usage:
#   scripts/backup-db.sh [options]
#
# Options:
#   --compose-file FILE   default: docker-compose.prod.yml next to the scripts directory
#   --env-file FILE       passed to docker compose (not needed on a server: compose reads .env itself)
#   --database NAME       default: POSTGRES_DB of the postgres container
#   --dir DIR             where the dumps go (default: backups/ next to the scripts directory)
#   --keep N              how many dumps of this database to keep, oldest deleted first (default 7; 0 = all)
#   -h, --help            this text
# Environment:
#   COMPOSE_PROJECT_NAME  selects another compose project than the one named in the compose file
#
# Prints the path of the new dump on stdout. The dump contains user data: the files are created for the
# owner only and the backup directory ignores itself in git.
set -euo pipefail

usage() {
  sed -n '2,/^set -euo/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//'
}

die() {
  echo "backup-db: $*" >&2
  exit 1
}

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE_FILE="$ROOT/docker-compose.prod.yml" ENV_FILE="" DATABASE="" DIR="$ROOT/backups" KEEP=7

need_value() { [ "$#" -ge 2 ] && [ -n "$2" ] || die "option $1 needs a value"; }

while [ "$#" -gt 0 ]; do
  case "$1" in
    --compose-file) need_value "$@"; COMPOSE_FILE="$2"; shift 2 ;;
    --env-file) need_value "$@"; ENV_FILE="$2"; shift 2 ;;
    --database) need_value "$@"; DATABASE="$2"; shift 2 ;;
    --dir) need_value "$@"; DIR="$2"; shift 2 ;;
    --keep) need_value "$@"; KEEP="$2"; shift 2 ;;
    -h | --help) usage; exit 0 ;;
    *) usage >&2; die "unknown option: $1" ;;
  esac
done

[[ "$KEEP" =~ ^(0|[1-9][0-9]*)$ ]] || die "invalid --keep: $KEEP"
[ -f "$COMPOSE_FILE" ] || die "compose file not found: $COMPOSE_FILE"
[ -z "$ENV_FILE" ] || [ -f "$ENV_FILE" ] || die "env file not found: $ENV_FILE"

compose() {
  docker compose -f "$COMPOSE_FILE" ${ENV_FILE:+--env-file "$ENV_FILE"} "$@"
}

# The variables in the single quotes belong to the shell inside the container.
# shellcheck disable=SC2016
[ -n "$DATABASE" ] || DATABASE="$(compose exec -T postgres sh -c 'printf %s "$POSTGRES_DB"' </dev/null)" ||
  die "cannot reach the postgres service (is the stack up?)"
[[ "$DATABASE" =~ ^[A-Za-z0-9_]+$ ]] || die "invalid database name: $DATABASE"

umask 077
mkdir -p "$DIR"
[ -f "$DIR/.gitignore" ] || printf '*\n' >"$DIR/.gitignore"

target="$DIR/$DATABASE-$(date -u +%Y%m%dT%H%M%SZ).dump"
[ ! -e "$target" ] || die "$target already exists, try again in a second"
partial="$target.partial"
trap 'rm -f "$partial"' EXIT

# shellcheck disable=SC2016
compose exec -T postgres sh -c 'exec pg_dump -U "$POSTGRES_USER" -d "$1" -Fc' pg_dump "$DATABASE" \
  </dev/null >"$partial" || die "pg_dump failed"
# A dump that pg_restore cannot list is not a backup.
compose exec -T postgres pg_restore --list <"$partial" >/dev/null || die "the dump is not readable"
mv "$partial" "$target"

if [ "$KEEP" -gt 0 ]; then
  # The timestamp in the name sorts chronologically, and the glob expands in that order.
  dumps=()
  for file in "$DIR/$DATABASE"-????????T??????Z.dump; do
    [ -f "$file" ] && dumps+=("$file")
  done
  excess=$((${#dumps[@]} - KEEP))
  for ((i = 0; i < excess; i++)); do
    rm -f "${dumps[i]}"
    echo "backup-db: removed old dump ${dumps[i]}" >&2
  done
fi

echo "backup-db: $(wc -c <"$target" | tr -d ' ') bytes" >&2
echo "$target"
