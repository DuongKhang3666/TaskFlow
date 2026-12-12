#!/usr/bin/env bash
# Smoke test of a running TaskFlow deployment (spec 12.6). Runs from the caller's machine.
#
#   scripts/smoke.sh <base-url> [--health-only]
#   scripts/smoke.sh https://localhost:8443
#
# Scenario: health -> config -> register a random user -> workspace -> board -> 2 lists -> 2 cards ->
# move cards -> verify order on GET /boards/:id -> delete the workspace.
# --health-only stops after /health and /config (use it while other endpoints are not deployed yet).
# Mutating requests send `Origin: <origin of the base URL>`: the API rejects POST /auth/* without an Origin that is
# listed in its CORS_ORIGINS (403), so CORS_ORIGINS must contain the origin you pass here.
# TLS verification is skipped (curl -k) when the host is localhost / 127.0.0.1 (Caddy's internal CA).
# Requires: bash, curl, node (JSON parsing). Every request has a timeout, so the script never hangs.
set -euo pipefail

usage() {
  sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'
  exit 2
}

BASE_URL=""
HEALTH_ONLY=0
for arg in "$@"; do
  case "$arg" in
    --health-only) HEALTH_ONLY=1 ;;
    -h | --help) usage ;;
    -*) echo "smoke: unknown option $arg" >&2; usage ;;
    *)
      [ -z "$BASE_URL" ] || usage
      BASE_URL="$arg"
      ;;
  esac
done
[ -n "$BASE_URL" ] || usage
BASE_URL="${BASE_URL%/}"
API="$BASE_URL/api/v1"
# scheme://host[:port] of the base URL (what a browser would send as Origin).
ORIGIN="$(printf '%s' "$BASE_URL" | sed -E 's#^([a-zA-Z][a-zA-Z0-9+.-]*://[^/]+).*#\1#')"

command -v curl >/dev/null || { echo "smoke: curl is required" >&2; exit 2; }
command -v node >/dev/null || { echo "smoke: node is required (JSON parsing)" >&2; exit 2; }

CURL_OPTS=(--silent --show-error --max-time 20 --connect-timeout 5)
case "$BASE_URL" in
  https://localhost* | https://127.0.0.1* | https://\[::1\]*) CURL_OPTS+=(--insecure) ;;
esac

BODY_FILE="$(mktemp)"
trap 'rm -f "$BODY_FILE"' EXIT

TOKEN=""
WORKSPACE_ID=""
STATUS=""

fail() {
  echo "smoke: FAILED - $*" >&2
  if [ -s "$BODY_FILE" ]; then
    # Tokens must never reach CI logs: redact accessToken values before printing.
    echo "smoke: last response body: $(head -c 400 "$BODY_FILE" | sed -E 's/("accessToken"[[:space:]]*:[[:space:]]*")[^"]*/\1[REDACTED]/g')" >&2
  fi
  cleanup_workspace
  exit 1
}

# request METHOD PATH EXPECTED_STATUS [JSON_BODY]  -> body in $BODY_FILE
request() {
  local method="$1" path="$2" expected="$3" data="${4:-}"
  local args=("${CURL_OPTS[@]}" --request "$method" --output "$BODY_FILE" --write-out '%{http_code}')
  [ -n "$TOKEN" ] && args+=(--header "Authorization: Bearer $TOKEN")
  [ "$method" != "GET" ] && args+=(--header "Origin: $ORIGIN")
  [ -n "$data" ] && args+=(--header 'Content-Type: application/json' --data "$data")
  : >"$BODY_FILE"
  if ! STATUS="$(curl "${args[@]}" "$API$path")"; then
    fail "$method $path: no response from $BASE_URL (connection error or timeout)"
  fi
  if [ "$STATUS" != "$expected" ]; then
    local hint=""
    [ "$STATUS" = "404" ] && hint=" (endpoint missing? use --health-only until the API is complete)"
    fail "$method $path: expected HTTP $expected, got $STATUS$hint"
  fi
  echo "ok   $method $path -> $STATUS"
}

# json_get a.b.c  (reads $BODY_FILE)
json_get() {
  node -e '
    const fs = require("fs");
    let value = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    for (const key of process.argv[2].split(".")) value = value == null ? undefined : value[key];
    if (value === undefined || value === null) process.exit(3);
    process.stdout.write(typeof value === "object" ? JSON.stringify(value) : String(value));
  ' "$BODY_FILE" "$1" || fail "response has no field '$1'"
}

# cards_in_list LIST_ID -> comma separated card ids in the order returned by GET /boards/:id
cards_in_list() {
  node -e '
    const detail = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    process.stdout.write(detail.cards.filter((card) => card.listId === process.argv[2]).map((card) => card.id).join(","));
  ' "$BODY_FILE" "$1" || fail "board detail has no cards array"
}

cleanup_workspace() {
  if [ -n "$WORKSPACE_ID" ] && [ -n "$TOKEN" ]; then
    curl "${CURL_OPTS[@]}" --output /dev/null --request DELETE \
      --header "Authorization: Bearer $TOKEN" --header "Origin: $ORIGIN" "$API/workspaces/$WORKSPACE_ID" >/dev/null 2>&1 || true
    WORKSPACE_ID=""
  fi
}

echo "smoke: target $BASE_URL"

request GET /health 200
[ "$(json_get status)" = "ok" ] || fail "/health status is not ok"
[ "$(json_get db)" = "ok" ] || fail "/health db is not ok"
echo "     version $(json_get version)"

request GET /config 200
json_get locales >/dev/null

if [ "$HEALTH_ONLY" = "1" ]; then
  echo "smoke: OK (health only)"
  exit 0
fi

SUFFIX="$(node -e 'process.stdout.write(Date.now().toString(36) + require("crypto").randomBytes(3).toString("hex"))')"
PASSWORD="Smoke-${SUFFIX}-1"

request POST /auth/register 201 \
  "{\"name\":\"Smoke Test\",\"email\":\"smoke-${SUFFIX}@taskflow.test\",\"password\":\"${PASSWORD}\"}"
TOKEN="$(json_get accessToken)"

request POST /workspaces 201 "{\"name\":\"Smoke ${SUFFIX}\"}"
WORKSPACE_ID="$(json_get id)"

request POST "/workspaces/$WORKSPACE_ID/boards" 201 '{"title":"Smoke board"}'
BOARD_ID="$(json_get id)"

request POST "/boards/$BOARD_ID/lists" 201 '{"title":"To do"}'
LIST_1="$(json_get id)"
request POST "/boards/$BOARD_ID/lists" 201 '{"title":"Done"}'
LIST_2="$(json_get id)"

request POST "/lists/$LIST_1/cards" 201 '{"title":"First card"}'
CARD_1="$(json_get id)"
request POST "/lists/$LIST_1/cards" 201 '{"title":"Second card"}'
CARD_2="$(json_get id)"

request GET "/boards/$BOARD_ID" 200
[ "$(cards_in_list "$LIST_1")" = "$CARD_1,$CARD_2" ] || fail "initial order in list 1 is not $CARD_1,$CARD_2"

# Reorder inside a list: second card to the top.
request POST "/cards/$CARD_2/move" 200 "{\"listId\":\"$LIST_1\",\"afterCardId\":null}"
request GET "/boards/$BOARD_ID" 200
[ "$(cards_in_list "$LIST_1")" = "$CARD_2,$CARD_1" ] || fail "after reorder, list 1 should be $CARD_2,$CARD_1"

# Move across lists: first card to the other list.
request POST "/cards/$CARD_1/move" 200 "{\"listId\":\"$LIST_2\",\"afterCardId\":null}"
request GET "/boards/$BOARD_ID" 200
[ "$(cards_in_list "$LIST_1")" = "$CARD_2" ] || fail "after cross-list move, list 1 should be $CARD_2"
[ "$(cards_in_list "$LIST_2")" = "$CARD_1" ] || fail "after cross-list move, list 2 should be $CARD_1"

request DELETE "/workspaces/$WORKSPACE_ID" 204
DELETED_ID="$WORKSPACE_ID"
WORKSPACE_ID=""
request GET "/workspaces/$DELETED_ID" 404

echo "smoke: OK"
