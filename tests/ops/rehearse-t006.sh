#!/usr/bin/env bash
set -euo pipefail
umask 077

root="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
cd "$root"
mode="${1:-full}"
[[ $mode == full || $mode == --fixtures-only || $mode == --jobs-only ]]
evidence="${ROZNAMA_T006_EVIDENCE_DIR:-/tmp/roznama-t006-evidence}"
mkdir -p "$evidence"

if [[ -n ${GOOGLE_CLIENT_ID:-}${GOOGLE_CLIENT_SECRET:-}${SMTP_HOST:-}${SMTP_PASSWORD:-}${VAPID_PRIVATE_KEY:-} ]]; then
  printf '%s\n' 'Clear inherited delivery and OAuth providers before rehearsal.' >&2
  exit 2
fi
unset DOCKER_HOST DOCKER_TLS DOCKER_TLS_VERIFY DOCKER_CERT_PATH
export DOCKER_CONTEXT=default TZ=Asia/Riyadh NEXT_TELEMETRY_DISABLED=1
disk() {
  df -Pk -- / "$HOME" "$root" | awk 'NR > 1 && $4 < 1048576 { low=1 } END { exit low }' ||
    { printf '%s\n' 'Less than 1 GiB free on a rehearsal filesystem.' >&2; return 1; }
}
disk
for tool in docker caddy gpg gpgconf rclone jq systemd-analyze; do command -v "$tool" >/dev/null; done
docker image inspect roznama:t000 postgres:17-alpine >/dev/null

project=roznama_t006_rehearsal
failure_project="${project}_fail"
for name in "$project" "$failure_project"; do
  [[ -z $(docker ps -aq --filter "label=com.docker.compose.project=$name") &&
     -z $(docker volume ls -q --filter "label=com.docker.compose.project=$name") &&
     -z $(docker network ls -q --filter "label=com.docker.compose.project=$name") ]] ||
    { printf '%s\n' 'An existing Compose resource uses the rehearsal project name.' >&2; exit 1; }
done
node --input-type=module - <<'JS'
import { createServer } from 'node:net';
for (const port of [13200, 13201, 13443]) {
  const server = createServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve));
  await new Promise((resolve) => server.close(resolve));
}
JS

scratch="$(mktemp -d)"
env_file="$scratch/fixture.env"
touch "$env_file"
compose=(docker compose -p "$project" --env-file "$env_file" -f deploy/compose.yml)
failure_compose=(docker compose -p "$failure_project" --env-file "$env_file" -f deploy/compose.yml)
caddy_pid='' started=false failed_started=false
cleanup() {
  local result=$? tidy=0
  trap - EXIT
  if [[ -n $caddy_pid ]]; then kill "$caddy_pid" 2>/dev/null || true; wait "$caddy_pid" 2>/dev/null || true; fi
  if "$started"; then
    "${compose[@]}" down >>"$evidence/08-cleanup.log" 2>&1 || tidy=1
    if [[ $(docker volume ls -q --filter "label=com.docker.compose.project=$project") == "${project}_postgres-data" ]]; then
      docker volume rm "${project}_postgres-data" >>"$evidence/08-cleanup.log" 2>&1 || tidy=1
    fi
  fi
  if "$failed_started"; then
    "${failure_compose[@]}" down >>"$evidence/08-cleanup.log" 2>&1 || tidy=1
    if [[ $(docker volume ls -q --filter "label=com.docker.compose.project=$failure_project") == "${failure_project}_postgres-data" ]]; then
      docker volume rm "${failure_project}_postgres-data" >>"$evidence/08-cleanup.log" 2>&1 || tidy=1
    fi
  fi
  rm -r -- "$scratch"
  if (( tidy )); then exit 1; fi
  exit "$result"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

export APP_ORIGIN=https://127.0.0.1:13443 BETTER_AUTH_URL=https://127.0.0.1:13443
export ROZNAMA_IMAGE=roznama:t006-local ROZNAMA_BIND_PORT=13200
export ROZNAMA_STATUS_DIR="$scratch/status" BACKUP_STATUS_PATH=/run/roznama/backup/status.json
export POSTGRES_DB="$project" POSTGRES_USER=fixture
export POSTGRES_PASSWORD="$(openssl rand -hex 24)"
export DATABASE_URL="postgresql://fixture:$POSTGRES_PASSWORD@postgres/$POSTGRES_DB"
export BETTER_AUTH_SECRET="$(openssl rand -hex 32)"
export CALENDAR_FEED_SECRET="$(openssl rand -hex 32)"
export GOOGLE_CLIENT_ID='' GOOGLE_CLIENT_SECRET='' SMTP_HOST='' SMTP_PORT='' SMTP_USER='' SMTP_PASSWORD='' SMTP_FROM=''
export VAPID_PUBLIC_KEY='' VAPID_PRIVATE_KEY='' VAPID_SUBJECT='' ADMIN_EMAIL_ALLOWLIST=''
export XDG_CONFIG_HOME="$scratch/caddy-config" XDG_DATA_HOME="$scratch/caddy-data"
mkdir "$ROZNAMA_STATUS_DIR" "$scratch/out" "$scratch/image"

if [[ ${ROZNAMA_REHEARSAL_REUSE_IMAGE:-0} == 1 ]]; then
  docker image inspect "$ROZNAMA_IMAGE" --format 'Reusing rehearsal image {{.Id}}'
else
  pnpm build:app >"$evidence/08-build-app.log" 2>&1
  pnpm build:jobs >"$evidence/08-build-jobs.log" 2>&1
  disk
  cp -a .next/standalone "$scratch/image/standalone"
  cp -a dist/jobs "$scratch/image/jobs"
  cp -a drizzle "$scratch/image/drizzle"
  cat >"$scratch/image/Dockerfile" <<'DOCKERFILE'
FROM roznama:t000
USER root
WORKDIR /app
RUN find /app -mindepth 1 -delete
COPY --chown=node:node standalone/ ./
COPY --chown=node:node jobs/ ./jobs/
COPY --chown=node:node drizzle/ ./drizzle/
USER node
CMD ["node", "server.js"]
DOCKERFILE
  DOCKER_BUILDKIT=0 docker build --network none --pull=false -t "$ROZNAMA_IMAGE" \
    "$scratch/image" >"$evidence/08-image.log" 2>&1
fi
disk

# Match the node group used by the production image without requiring host sudo.
docker run --rm --network none --user 0:0 --entrypoint sh \
  --mount "type=bind,source=$ROZNAMA_STATUS_DIR,target=/status" "$ROZNAMA_IMAGE" \
  -c 'chgrp 1000 /status && chmod 2750 /status'
[[ $(stat -c '%g:%a' "$ROZNAMA_STATUS_DIR") == 1000:2750 ]]

started=true
"${compose[@]}" up -d --wait --wait-timeout 60 >"$evidence/08-compose.log" 2>&1
printf '%s\n' 'Production Compose web and database are healthy.'
psql=("${compose[@]}" exec -T postgres psql -XAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB")
postgres_id="$("${compose[@]}" ps -q postgres)"
docker inspect --format '{{json .HostConfig.PortBindings}}' "$postgres_id" |
  jq -e '. == null or length == 0' >/dev/null
initial_migrations="$("${psql[@]}" -c 'select count(*) from drizzle.__drizzle_migrations')"
(( initial_migrations > 0 ))
"${compose[@]}" run --rm -T --no-deps migrate >>"$evidence/08-compose.log" 2>&1
[[ $("${psql[@]}" -c 'select count(*) from drizzle.__drizzle_migrations') == "$initial_migrations" ]]
printf '%s\n' 'Database has no host ports and migrations are idempotent.'

if [[ $mode != --fixtures-only ]]; then
  bash tests/ops/release-jobs.test.sh "$project" "$env_file" >"$evidence/r1-release-jobs.log" 2>&1
fi
if [[ $mode == --jobs-only ]]; then exit 0; fi

pnpm exec esbuild tests/fixtures/admin/rehearsal.ts --bundle --platform=node --target=node22 --format=cjs \
  --external:pg --external:pino --outfile="$scratch/rehearsal.cjs" >"$evidence/08-fixture-build.log" 2>&1
"${compose[@]}" run --rm -T --no-deps --user "$(id -u):$(id -g)" --entrypoint node --env CALENDAR_FEED_SECRET \
  -v "$scratch/rehearsal.cjs:/app/jobs/rehearsal.cjs:ro" \
  -v "$root/tests/fixtures/sources:/app/rehearsal-fixtures:ro" \
  -v "$scratch/out:/app/rehearsal-out" fetch /app/jobs/rehearsal.cjs \
  >"$evidence/08-fixture-counts.json" 2>"$evidence/08-fixture-run.log"
jq -e '.published > 0 and .baselineNotifications == 0 and .revisedEvents == 1 and
  .eligibleChanges == 1 and .plannedChangeRows == 1 and .emptyClaimRequests == 0' \
  "$evidence/08-fixture-counts.json" >/dev/null

if [[ $mode == --fixtures-only ]]; then exit 0; fi

failed_started=true
if ROZNAMA_BIND_PORT=13201 DATABASE_URL="postgresql://fixture:$POSTGRES_PASSWORD@postgres/does_not_exist" \
  "${failure_compose[@]}" up -d --wait --wait-timeout 60 >"$evidence/08-migration-failure.log" 2>&1; then
  printf '%s\n' 'Web launch incorrectly passed with failed migrations.' >&2
  exit 1
fi
[[ -z $("${failure_compose[@]}" ps --status running -q web) ]]

bash tests/ops/timers.test.sh >"$evidence/06-timers.log" 2>&1
bash tests/ops/caddy.test.sh >"$evidence/05-caddy.log" 2>&1
{
  printf '{\n admin off\n auto_https disable_redirects\n skip_install_trust\n}\n'
  sed -e 's/__ROZNAMA_DOMAIN__/https:\/\/127.0.0.1:13443/' \
    -e 's/__ROZNAMA_BIND_PORT__/13200/' \
    -e '/^https:.* {$/a\  bind 127.0.0.1\n  tls internal' deploy/Caddyfile.roznama
} >"$scratch/Caddyfile"
caddy validate --config "$scratch/Caddyfile" --adapter caddyfile >>"$evidence/05-caddy.log" 2>&1
caddy run --config "$scratch/Caddyfile" --adapter caddyfile >"$scratch/caddy.log" 2>&1 &
caddy_pid=$!
ca="$XDG_DATA_HOME/caddy/pki/authorities/local/root.crt"
client=(curl --noproxy '*' --silent --fail --max-time 4 --cacert "$ca")
for _ in {1..40}; do
  if [[ -f $ca ]] && "${client[@]}" "$APP_ORIGIN/api/health" >"$scratch/health.json" 2>/dev/null; then break; fi
  sleep 0.1
done
"${client[@]}" "$APP_ORIGIN/api/health" >"$scratch/health.json"
mapfile -t feeds <"$scratch/out/feed-paths"
[[ ${#feeds[@]} -eq 2 ]]
"${client[@]}" -D "$scratch/feed-headers" "$APP_ORIGIN${feeds[0]}" >"$scratch/calendar"
grep -qi '^content-type: text/calendar' "$scratch/feed-headers"
grep -qi '^cache-control:.*no-store' "$scratch/feed-headers"
grep -q '^BEGIN:VCALENDAR' "$scratch/calendar"
[[ $(curl --noproxy '*' -s --max-time 4 --cacert "$ca" -o /dev/null -w '%{http_code}' "$APP_ORIGIN${feeds[1]}") == 404 ]]
[[ $(curl --noproxy '*' -s --max-time 4 --cacert "$ca" -o /dev/null -w '%{http_code}' \
  "$APP_ORIGIN/api/settings/feed?credential=rehearsal-query-canary") == 405 ]]
"${compose[@]}" logs --no-color web >"$scratch/web.log" 2>&1
for path in "${feeds[@]}"; do
  token="${path#/cal/}"
  if grep -qF "${token%.ics}" "$scratch/caddy.log" "$scratch/web.log"; then
    printf '%s\n' 'A synthetic calendar credential reached a log.' >&2
    exit 1
  fi
done
if grep -qF 'rehearsal-query-canary' "$scratch/caddy.log" "$scratch/web.log"; then exit 1; fi
printf '%s\n' 'Release TLS, feed content, missing feed response and log privacy passed.' >>"$evidence/05-caddy.log"

disk
bash tests/ops/backup.test.sh "$project" "$env_file" >"$evidence/07-backup.log" 2>&1
"${compose[@]}" exec -T web node -e '
  const status = JSON.parse(require("node:fs").readFileSync(process.env.BACKUP_STATUS_PATH, "utf8"));
  if (status.outcome !== "succeeded" || !status.lastSuccessAt) process.exit(1);
' >>"$evidence/07-backup.log" 2>&1

printf 'Rehearsal passed on %s with %s.\n' "$(git rev-parse --short HEAD)" "$ROZNAMA_IMAGE"
