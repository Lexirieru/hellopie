#!/usr/bin/env bash
# Deploy the HelloPie API (Postgres + engine + backend, Docker) to a shared VPS. Every run needs Axel's approval.
#
#   DEPLOY_HOST=ubuntu@<server> deploy/vps/deploy.sh
#
# What it does, from your machine:
#   1. exports engine/, apps/be/, chains/, sc/deployments/ and deploy/vps/ from `git archive HEAD` (never the working
#      tree, so never a .env, node_modules, .git or apps/fe) and writes REVISION;
#   2. checks the server: env files present with mode 600, CHAIN=base-sepolia|base, free disk, port 4400 not taken
#      by something else;
#   3. rsyncs the export to $DEPLOY_DIR/src (default /home/ubuntu/hellopie/src);
#   4. builds both images ON the server (one after the other, to keep memory low), keeping the previous images as
#      :prev, and runs `docker compose -p hellopie up -d`;
#   5. waits for /v1/health on 127.0.0.1:4400 (ok, engine up, the new revision), reads /v1/status, and checks that
#      /internal/* answers 404 from the host. A failed health check puts the :prev images back (exit 4). A 401 on
#      /internal/* stops the backend (exit 6): the loopback check would be open.
#
# Only the `hellopie` compose project is touched: no other container, image, volume or nginx site. No prune of
# anything but this project's dangling images.
#
# Options:
#   DEPLOY_DIR=/home/ubuntu/hellopie       where .env.{db,be,engine} and src/ live
#   DEPLOY_FROM_WORKTREE=1                 ship the working tree (rsync with excludes) instead of `git archive HEAD`;
#                                          REVISION gets a "-worktree" suffix. Needs Axel's approval like any deploy.
#   DEPLOY_ALLOW_DIRTY=1                   allow uncommitted changes in the shipped folders (git archive still ships HEAD)
#   DEPLOY_CHECK_ONLY=1                    run steps 1-2 only
#   DEPLOY_MIN_FREE_GB=3                   refuse to build with less free disk than this
#
# Exit codes: 2 usage, 3 a check failed (nothing changed), 4 unhealthy and rolled back, 5 rollback unhealthy too,
# 6 /internal/* reachable from the host (backend stopped).
set -euo pipefail

HOST="${DEPLOY_HOST:-}"
DIR="${DEPLOY_DIR:-/home/ubuntu/hellopie}"
MIN_FREE_GB="${DEPLOY_MIN_FREE_GB:-3}"
SHIPPED=(engine apps/be chains sc/deployments deploy/vps)

say() { printf '[deploy-vps] %s\n' "$*"; }
die() { local code="$1"; shift; say "STOP: $*"; exit "$code"; }

[ -n "$HOST" ] || die 2 "set DEPLOY_HOST (e.g. ubuntu@<server>)"
case "$DIR" in /*) ;; *) die 2 "DEPLOY_DIR must be absolute" ;; esac
ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"
for p in "${SHIPPED[@]}"; do [ -e "$p" ] || die 2 "missing $p in the repo"; done

if [ -z "${DEPLOY_ALLOW_DIRTY:-}" ] && [ -z "${DEPLOY_FROM_WORKTREE:-}" ]; then
  if [ -n "$(git status --porcelain -- "${SHIPPED[@]}")" ]; then
    die 3 "uncommitted changes in ${SHIPPED[*]} (commit them, or DEPLOY_ALLOW_DIRTY=1 to ship HEAD anyway)"
  fi
fi

# Destructive migrations stop the deploy, as in deploy/deploy.sh: only migrations added since the revision the server
# runs are checked (a fresh database runs them all, including older ones that drop things on purpose), and a migration
# that already ran must not change or disappear.
SERVER_REV="$(ssh -o BatchMode=yes "$HOST" "cat '$DIR/src/REVISION' 2>/dev/null || true" | sed 's/-worktree$//')"
if [ -n "$SERVER_REV" ]; then
  git cat-file -e "$SERVER_REV^{commit}" 2>/dev/null || die 3 "the server runs $SERVER_REV, which this checkout does not know (git fetch)"
  changed="$(git diff --name-only --diff-filter=MDR "$SERVER_REV" HEAD -- apps/be/migrations)"
  [ -z "$changed" ] || die 3 "migrations that already ran were changed or removed: $changed"
  for f in $(git diff --name-only --diff-filter=A "$SERVER_REV" HEAD -- apps/be/migrations); do
    if git show "HEAD:$f" | bash deploy/destructive-sql.sh >&2; then
      die 3 "destructive statement in new migration $f (deploy/destructive-sql.sh); ask Axel"
    fi
  done
  say "server runs $SERVER_REV; new migrations checked"
else
  say "no REVISION on the server: first deploy, every migration runs on an empty database"
fi

# 1. Export.
STAGE="$(mktemp -d "${TMPDIR:-/tmp}/hellopie-vps.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT
REV="$(git rev-parse --short=7 HEAD)"
if [ -n "${DEPLOY_FROM_WORKTREE:-}" ]; then
  REV="$REV-worktree"
  for p in "${SHIPPED[@]}"; do
    mkdir -p "$STAGE/$(dirname "$p")"
    rsync -a \
      --include '.env.example' --exclude node_modules --exclude .git --exclude '.env' --exclude '.env.*' \
      --exclude '.DS_Store' --exclude 'test/' --exclude 'load/' --exclude 'spikes/' --exclude 'scripts/out/' \
      "$p/" "$STAGE/$p/"
  done
else
  git archive HEAD -- "${SHIPPED[@]}" | tar -x -C "$STAGE"
  for p in "${SHIPPED[@]}"; do [ -e "$STAGE/$p" ] || die 3 "$p is not committed at HEAD (commit it, or DEPLOY_FROM_WORKTREE=1)"; done
fi
printf '%s\n' "$REV" > "$STAGE/REVISION"
if find "$STAGE" \( -name '.env' -o -name '.env.*' \) ! -name '.env.example' | grep -q .; then
  die 3 "an env file ended up in the export; refusing to ship it"
fi
say "revision $REV, $(du -sh "$STAGE" | cut -f1) to ship"

# 2. Server checks (read-only). Values are never printed: only names and pass/fail.
ssh -o BatchMode=yes "$HOST" DIR="$DIR" MIN_FREE_GB="$MIN_FREE_GB" bash -s <<'REMOTE' || die 3 "server checks failed (nothing changed)"
set -euo pipefail
fail=0
for f in .env.db .env.be .env.engine; do
  p="$DIR/$f"
  if [ ! -f "$p" ]; then echo "missing $p (names in deploy/vps/env.${f#.env.}.example)"; fail=1; continue; fi
  m="$(stat -c %a "$p")"; [ "$m" = 600 ] || { echo "$p has mode $m, want 600"; fail=1; }
done
if [ -f "$DIR/.env.be" ]; then
  grep -qE '^CHAIN=(base-sepolia|base)$' "$DIR/.env.be" || { echo ".env.be must set CHAIN=base-sepolia or CHAIN=base (unquoted)"; fail=1; }
  for k in DATABASE_URL ENGINE_API_KEY SECRETS_MASTER_KEY FE_ORIGIN; do
    grep -qE "^$k=.+" "$DIR/.env.be" || { echo ".env.be: $k is empty or missing"; fail=1; }
  done
  grep -qE '^(PORT|ENGINE_URL)=' "$DIR/.env.be" && echo "note: PORT/ENGINE_URL in .env.be are overridden by docker-compose.yml"
fi
if [ -f "$DIR/.env.engine" ]; then
  for k in NEARAI_API_KEY DATABASE_URL ENGINE_API_KEY; do
    grep -qE "^$k=.+" "$DIR/.env.engine" || { echo ".env.engine: $k is empty or missing"; fail=1; }
  done
fi
if [ -f "$DIR/.env.db" ]; then
  grep -qE '^POSTGRES_PASSWORD=.+' "$DIR/.env.db" || { echo ".env.db: POSTGRES_PASSWORD is empty"; fail=1; }
fi
free_gb=$(df --output=avail -BG / | tail -1 | tr -dc 0-9)
[ "$free_gb" -ge "$MIN_FREE_GB" ] || { echo "only ${free_gb}G free on /, need ${MIN_FREE_GB}G to build"; fail=1; }
if ss -ltnH 'sport = :4400' | grep -q . && ! docker ps --format '{{.Names}}' | grep -qx hellopie-net; then
  echo "port 4400 is taken by something that is not hellopie-net"; fail=1
fi
avail_mb=$(awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo)
echo "server: ${free_gb}G free disk, ${avail_mb} MiB available memory"
[ "$avail_mb" -ge 500 ] || echo "warning: under 500 MiB available; the stack needs ~450-600 MiB and the build more (swap will be used)"
exit "$fail"
REMOTE
say "server checks passed"
[ -z "${DEPLOY_CHECK_ONLY:-}" ] || { say "DEPLOY_CHECK_ONLY=1: stopping here"; exit 0; }

# 3. Ship.
ssh -o BatchMode=yes "$HOST" "mkdir -p '$DIR/src'"
rsync -az --delete "$STAGE/" "$HOST:$DIR/src/"
say "source synced to $DIR/src"

# 4 + 5. Build on the server, start, check; roll back on failure.
ssh -o BatchMode=yes "$HOST" DIR="$DIR" REV="$REV" bash -s <<'REMOTE'
set -euo pipefail
cd "$DIR/src/deploy/vps"
dc() { docker compose -p hellopie "$@"; }
say() { printf '[deploy-vps:server] %s\n' "$*"; }

for img in hellopie-be hellopie-engine; do
  if docker image inspect "$img:latest" >/dev/null 2>&1; then docker tag "$img:latest" "$img:prev"; fi
done

# One image at a time: the box has ~2 GB of RAM shared with production services.
dc build hellopie-be
dc build hellopie-engine
dc up -d --remove-orphans

health() {
  # prints the backend's /v1/health body, or nothing
  curl -s --max-time 5 http://127.0.0.1:4400/v1/health || true
}
wait_healthy() {
  local want="$1" body
  for _ in $(seq 1 40); do
    body="$(health)"
    if printf '%s' "$body" | grep -q '"ok":true' && printf '%s' "$body" | grep -q '"engine":true' \
       && printf '%s' "$body" | grep -q "\"revision\":\"$want\""; then
      say "healthy: $body"; return 0
    fi
    sleep 3
  done
  say "not healthy, last /v1/health: ${body:-<no answer>}"
  return 1
}

if ! wait_healthy "$REV"; then
  # The engine shares hellopie-net's network namespace; if that container was recreated, recreate both once.
  say "retrying once with the engine and backend recreated"
  dc up -d --force-recreate --no-deps hellopie-be hellopie-engine
  if ! wait_healthy "$REV"; then
    dc logs --tail 40 hellopie-be hellopie-engine 2>&1 | grep -viE 'key|secret|token|password' || true
    if docker image inspect hellopie-be:prev >/dev/null 2>&1 && docker image inspect hellopie-engine:prev >/dev/null 2>&1; then
      say "rolling back to the :prev images"
      docker tag hellopie-be:prev hellopie-be:latest
      docker tag hellopie-engine:prev hellopie-engine:latest
      dc up -d --no-build --force-recreate --no-deps hellopie-be hellopie-engine
      for _ in $(seq 1 40); do
        b="$(health)"
        if printf '%s' "$b" | grep -q '"ok":true'; then say "rollback healthy: $b"; exit 4; fi
        sleep 3
      done
      say "rollback is not healthy either"; exit 5
    fi
    say "no previous images to roll back to (first deploy)"; exit 4
  fi
fi

status_code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 http://127.0.0.1:4400/v1/status || true)"
say "/v1/status -> $status_code"

# Layer 2 of the /internal/* protection: from the host, the backend must not see loopback. Each must be 404.
for p in /internal/v1/wallet/balance /x/../internal/v1/wallet/balance //x/internal/v1/wallet/balance; do
  c="$(curl -s -o /dev/null --path-as-is -w '%{http_code}' --max-time 5 "http://127.0.0.1:4400$p" || true)"
  if [ "$c" != 404 ]; then
    say "$p answered $c from the host (want 404): stopping the backend"
    dc stop hellopie-be
    exit 6
  fi
done
say "/internal/* answers 404 from the host"

# Only this project's dangling images (the layers the new build replaced). Nothing else is pruned.
docker image prune -f --filter label=com.docker.compose.project=hellopie >/dev/null || true
docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' hellopie-postgres hellopie-be hellopie-engine hellopie-net || true
df -h / | tail -1
REMOTE
say "deployed $REV"
