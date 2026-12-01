#!/usr/bin/env bash
set -euo pipefail

image=${1:?Usage: smoke-image.sh IMAGE EVIDENCE_DIR}
evidence=${2:?An evidence directory is required}
mkdir -p "$evidence"
prefix="roznama-t000-image-$$"
network="$prefix"
db="$prefix-db"
app="$prefix-app"
network_created=false
db_created=false
app_created=false

cleanup() {
  if "$app_created"; then docker rm -fv "$app" >/dev/null; fi
  if "$db_created"; then docker rm -fv "$db" >/dev/null; fi
  if "$network_created"; then docker network rm "$network" >/dev/null; fi
}
trap cleanup EXIT

export PGUSER="r$(openssl rand -hex 6)" PGPASSWORD="$(openssl rand -hex 24)"
export POSTGRES_USER="$PGUSER" POSTGRES_PASSWORD="$PGPASSWORD" POSTGRES_DB=roznama
export TZ=Asia/Riyadh DATABASE_URL=postgresql://db:5432/roznama
export APP_ORIGIN=http://127.0.0.1:3200 BETTER_AUTH_URL=http://127.0.0.1:3200
app_env=(-e PGUSER -e PGPASSWORD -e DATABASE_URL -e APP_ORIGIN -e BETTER_AUTH_URL -e TZ)

docker network create --internal "$network" >/dev/null
network_created=true
test "$(docker network inspect -f '{{.Internal}}' "$network")" = true
docker create --name "$db" --network "$network" --network-alias db \
  -e POSTGRES_USER -e POSTGRES_PASSWORD -e POSTGRES_DB -e TZ postgres:17-alpine >/dev/null
db_created=true
docker start "$db" >/dev/null

ready=false
for attempt in {1..45}; do
  if docker exec "$db" sh -c 'pg_isready -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' >/dev/null; then
    ready=true
    break
  fi
  sleep 1
done
"$ready"

docker create --name "$app" --network "$network" --publish 127.0.0.1:3200:3000 \
  "${app_env[@]}" "$image" >/dev/null
app_created=true
docker start "$app" >/dev/null

test "$(docker inspect -f '{{(index (index .HostConfig.PortBindings "3000/tcp") 0).HostIp}}:{{(index (index .HostConfig.PortBindings "3000/tcp") 0).HostPort}}' "$app")" = 127.0.0.1:3200
test "$(docker exec "$app" id -u)" -ne 0
if docker exec "$app" sh -c 'command -v pnpm' >/dev/null; then exit 1; fi

docker exec -i "$app" node --input-type=module - <<'NODE'
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';

const get = (path) => fetch('http://127.0.0.1:3000' + path, { signal: AbortSignal.timeout(3000) });
let ready;
for (let attempt = 0; attempt < 60; attempt++) {
  try {
    ready = await get('/api/health');
    if (ready.ok) break;
  } catch {}
  await wait(500);
}
assert.equal(ready?.status, 200);
assert.deepEqual(await ready.json(), { status: 'ok', database: 'ready' });
const page = await get('/');
assert.match(await page.text(), /<html[^>]*lang="ar"[^>]*dir="rtl"/);
assert.equal((await get('/manifest.webmanifest')).status, 200);
assert.equal((await get('/icons/roznama-192.png')).status, 200);
assert.equal((await get('/sw.js')).headers.get('cache-control'), 'no-cache');
assert.equal(new Date('2026-12-01T00:00:00Z').getHours(), 3);
NODE

run_job() {
  local suffix=$1 kind=$2 mode=$3 expected=$4
  shift 4
  local output="$evidence/container-$suffix.jsonl"
  local status=0
  timeout --foreground 15s docker run --rm --network "$network" "${app_env[@]}" \
    "$image" node "/app/jobs/$kind.cjs" "$@" >"$output" 2>&1 || status=$?
  test "$status" -eq "$expected"
  node --input-type=module - "$output" "$kind" "$mode" "$expected" <<'NODE'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const [, , file, job, mode, status] = process.argv;
const text = readFileSync(file, 'utf8');
for (const value of [process.env.PGUSER, process.env.PGPASSWORD, process.env.DATABASE_URL, 'postgresql://']) {
  if (value && text.includes(value)) throw new Error('Sensitive configuration found in a job log');
}
const rows = text.trim().split('\n').map((line) => JSON.parse(line));
const [started, finished] = rows;
assert.equal(rows.length, 2);
const { runId } = started;
assert.match(runId, /^[0-9a-f-]{36}$/);
for (const row of rows) {
  assert.equal(row.runId, runId);
  assert.equal(row.job, job);
  assert.equal(row.mode, mode);
  assert.equal(row.timeZone, 'Asia/Riyadh');
}
assert.equal(started.event, 'job.started');
assert.equal(finished.event, status === '0' ? 'job.finished' : 'job.failed');
assert.equal(finished.database, status === '0' ? 'ready' : 'unready');
NODE
}

run_job fetch fetch normal 0
run_job fetch-silent fetch silent 0 --silent
run_job dispatch dispatch normal 0
docker stop "$db" >/dev/null
run_job db-down fetch normal 1
printf '%s\n' 'Container app and three successful jobs passed. Database-down job exited 1.' \
  'Loopback binding, nonroot Node runtime, Riyadh time, safe logs, and internal network passed.' \
  >"$evidence/container-summary.log"
