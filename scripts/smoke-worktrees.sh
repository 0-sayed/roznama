#!/usr/bin/env bash
set -euo pipefail

evidence=${1:?Usage: smoke-worktrees.sh EVIDENCE_DIR}
evidence=$(realpath -m "$evidence")
mkdir -p "$evidence"
source_root=$(cd "$(dirname "$0")/.." && pwd)
scratch=$(mktemp -d "${T000_SCRATCH_ROOT:-/tmp}/roznama-t000-qa.XXXXXX")
prefix="roznama-t000-wtc-${scratch##*.}"
prefix=${prefix,,}
base="$scratch/$prefix"
worktrees=("$scratch/a" "$scratch/b")
pids=()
ports=()
started=false

compose_ids() {
  docker ps -aq --filter "label=com.docker.compose.project.working_dir=$1" \
    --filter "label=com.docker.compose.service=$2"
}

cleanup() {
  local status=$?
  trap - EXIT
  local pid worktree volume port
  for pid in "${pids[@]}"; do
    if kill -0 "$pid" 2>/dev/null; then kill -TERM -- "-$pid" 2>/dev/null || true; fi
    wait "$pid" 2>/dev/null || true
  done
  if "$started"; then
    (cd "$base" && wtc stop 1 2) || status=1
    while IFS= read -r volume; do
      if [[ "$volume" == "$prefix"-* ]]; then
        docker volume rm "$volume" >/dev/null || status=1
      fi
    done < <(docker volume ls -q --filter label=com.docker.compose.project)
    for worktree in "${worktrees[@]}"; do
      test -z "$(docker ps -aq --filter "label=com.docker.compose.project.working_dir=$worktree")" || status=1
    done
    for port in "${ports[@]}"; do
      test -z "$(ss -H -ltn "sport = :$port")" || status=1
    done
  fi
  rm -rf -- "$scratch"
  if [[ "$status" == 0 ]]; then
    printf '%s\n' 'Both worktree apps, Compose stacks, and scratch volumes were removed.' \
      >>"$evidence/worktree-summary.log"
  fi
  exit "$status"
}
trap cleanup EXIT

check_disk() {
  df -Pk / "$scratch" | awk 'NR > 1 && $4 < 1572864 { low = 1 } END { exit low }'
}

snapshot() {
  mkdir -p "$1"
  rsync -a --exclude='.git' --exclude='.agents' --exclude='.codex' --exclude='.aws' \
    --exclude='.superpowers' --exclude='.worktrees' --include='.env.example' --exclude='.env*' \
    --exclude='node_modules' --exclude='.next' --exclude='.next-dev' --exclude='dist' \
    --exclude='coverage' --exclude='*.tsbuildinfo' --exclude='next-env.d.ts' \
    --exclude='test-results' --exclude='playwright-report' "$source_root/" "$1/"
}

check_disk
snapshot "$base"
git init -q -b main "$base"
git -C "$base" worktree add --orphan -b qa/t000-a "${worktrees[0]}"
git -C "$base" worktree add --orphan -b qa/t000-b "${worktrees[1]}"
test "$(git -C "$base" worktree list --porcelain | grep -c '^worktree ')" -eq 3

for worktree in "${worktrees[@]}"; do
  snapshot "$worktree"
  (cd "$worktree" && LEFTHOOK=0 pnpm install --frozen-lockfile --offline)
  check_disk
done

(
  cd "$base"
  pnpm env:setup
  wtc list
)
started=true
(cd "$base" && wtc start 1 2)

for index in 0 1; do
  worktree=${worktrees[index]}
  (
    cd "$worktree"
    node --env-file=.env --input-type=module - <<'NODE'
import assert from 'node:assert/strict';
import { resolveLocalEnv } from './scripts/local-env.mjs';
const env = resolveLocalEnv(process.env);
const app = new URL(env.DATABASE_URL);
const test = new URL(env.TEST_DATABASE_URL);
assert.equal(app.port, env.POSTGRES_PORT);
assert.equal(app.pathname, '/roznama');
assert.equal(test.port, env.TEST_POSTGRES_PORT);
assert.equal(test.pathname, '/roznama_test');
assert.equal(env.APP_ORIGIN, 'http://127.0.0.1:' + env.APP_PORT);
assert.equal(env.BETTER_AUTH_URL, env.APP_ORIGIN);
console.log(JSON.stringify({
  appPort: env.APP_PORT, pg: env.POSTGRES_PORT, testPg: env.TEST_POSTGRES_PORT,
  app: env.APP_ORIGIN, auth: env.BETTER_AUTH_URL,
}));
NODE
  ) >"$scratch/env-$index.json"
  port=$(node -p 'require(process.argv[1]).appPort' "$scratch/env-$index.json")
  test -z "$(ss -H -ltn "sport = :$port")"
  ports+=("$port")
  (cd "$worktree" && exec setsid pnpm dev) >"$evidence/worktree-$index-app.log" 2>&1 &
  pids+=("$!")

  for service in postgres postgres-test; do
    id=$(compose_ids "$worktree" "$service")
    test -n "$id"
    docker inspect --format '{{range .Mounts}}{{.Name}}{{end}}' "$id" >>"$scratch/volumes"
    ready=false
    for attempt in {1..30}; do
      if docker exec "$id" pg_isready -h 127.0.0.1 >/dev/null 2>&1; then
        ready=true
        break
      fi
      sleep 1
    done
    if [[ "$ready" != true ]]; then
      printf 'Worktree %s %s did not become ready.\n' "$((index + 1))" "$service" >&2
      exit 1
    fi
    database=$(docker exec "$id" sh -ec '
      role=$(psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "SELECT current_user")
      test "$role" = "$POSTGRES_USER"
      psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "SELECT current_database()"
    ')
    if [[ "$service" == postgres ]]; then
      test "$database" = roznama
    else
      test "$database" = roznama_test
    fi
  done

  origin=$(node -p 'require(process.argv[1]).app' "$scratch/env-$index.json")
  healthy=false
  for attempt in {1..45}; do
    if curl --max-time 3 -fsS "$origin/api/health" >"$scratch/health-$index.json" 2>/dev/null; then
      healthy=true
      break
    fi
    sleep 1
  done
  "$healthy"
  node -e 'const r=require(process.argv[1]); if(r.status!=="ok"||r.database!=="ready") process.exit(1)' \
    "$scratch/health-$index.json"
done

node --input-type=module - "$scratch" >"$evidence/worktree-summary.log" <<'NODE'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const directory = process.argv[2];
const configs = ['env-0.json', 'env-1.json'].map((file) => JSON.parse(readFileSync(join(directory, file), 'utf8')));
const [a, b] = configs;
assert.equal(new Set(configs.flatMap(({ appPort, pg, testPg }) => [appPort, pg, testPg])).size, 6);
assert.notEqual(a.app, b.app);
assert.notEqual(a.auth, b.auth);
const volumes = readFileSync(join(directory, 'volumes'), 'utf8').trim().split('\n');
assert.equal(new Set(volumes).size, 4);
for (const [index, config] of configs.entries()) console.log('Worktree ' + (index + 1) + ' ' + JSON.stringify(config));
for (const volume of volumes) console.log('Volume ' + volume);
console.log('Both app health routes and all four database identities passed.');
NODE
