#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
root="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
cd "$root"
mode=${1:-full}
[[ $# -le 1 && ( $mode == full || $mode == --local-release ) ]]
evidence=$(mktemp -d "${TMPDIR:-/tmp}/roznama-t009-evidence-XXXXXX")
log="$evidence/rehearsal.log"
: >"$log"
printf 'T009 rehearsal evidence: %s\n' "$evidence"
trap 'printf "Rehearsal stopped at line %s.\n" "$LINENO" >&2' ERR

if [[ -n ${GOOGLE_CLIENT_ID:-}${GOOGLE_CLIENT_SECRET:-}${SMTP_HOST:-}${SMTP_PASSWORD:-}${VAPID_PRIVATE_KEY:-} ]]; then
  printf '%s\n' 'Clear provider configuration before rehearsal.' >&2
  exit 2
fi
unset DOCKER_HOST DOCKER_TLS DOCKER_TLS_VERIFY DOCKER_CERT_PATH
unset APP_ORIGIN BETTER_AUTH_URL DATABASE_URL POSTGRES_DB POSTGRES_USER POSTGRES_PASSWORD
unset ROZNAMA_IMAGE ROZNAMA_BIND_PORT ROZNAMA_STATUS_DIR ROZNAMA_BACKUP_DIR ROZNAMA_BACKUP_MODE
unset BACKUP_DESTINATION BACKUP_RCLONE_CONFIG BACKUP_GPG_HOME BACKUP_GPG_RECIPIENT BACKUP_GPG_SIGNER
unset BACKUP_STATUS_PATH BETTER_AUTH_SECRET CALENDAR_FEED_SECRET SMTP_PORT SMTP_USER SMTP_FROM
unset GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET SMTP_HOST SMTP_PASSWORD VAPID_PUBLIC_KEY VAPID_PRIVATE_KEY VAPID_SUBJECT
export TZ=Asia/Riyadh NEXT_TELEMETRY_DISABLED=1
tools=(docker curl gpg gpgconf jq node openssl)
if [[ $mode == full ]]; then tools+=(caddy); fi
for tool in "${tools[@]}"; do
  if ! command -v "$tool" >/dev/null; then
    printf 'T009 rehearsal blocked: missing local %s.\n' "$tool" | tee -a "$log" >&2
    exit 2
  fi
done
docker_root=$(docker --context default info --format '{{.DockerRootDir}}') ||
  { printf '%s\n' 'Cannot read the local Docker data root.' >&2; exit 2; }
[[ $docker_root == /* ]] || { printf '%s\n' 'Invalid local Docker data root.' >&2; exit 2; }
disk() {
  local filesystems
  filesystems=$(df -Pk -- / "$HOME" "$root" "$evidence" "$docker_root") ||
    { printf '%s\n' 'Cannot read space on a rehearsal filesystem.' >&2; return 1; }
  awk 'NR>1 && $4<1048576 {low=1} END {exit low}' <<<"$filesystems" ||
    { printf '%s\n' 'Less than 1 GiB free on a rehearsal filesystem.' >&2; return 1; }
}
disk
docker --context default image inspect roznama:t000 postgres:17-alpine >/dev/null 2>&1 ||
  { printf '%s\n' 'T009 rehearsal requires the two existing local images.' >&2; exit 2; }
[[ -f .next/standalone/server.js && -f dist/jobs/migrate.cjs ]] ||
  { printf '%s\n' 'Build the app and jobs locally before rehearsal.' >&2; exit 2; }
bash tests/ops/bootstrap-staging.test.sh >>"$log" 2>&1

node --input-type=module - <<'JS'
import { createServer } from 'node:net';
for (const port of [13212, 13213, 13446, 13447]) {
  const server = createServer();
  await new Promise((resolve, reject) =>
    server.once('error', reject).listen(port, '127.0.0.1', resolve));
  await new Promise(resolve => server.close(resolve));
}
JS
final_project="roznama_t009_$$"
failed_project="${final_project}_fail"
export REHEARSAL_IMAGES="roznama-t009-$$" REHEARSAL_DOCKER
REHEARSAL_DOCKER=$(command -v docker)
for project in "$final_project" "$failed_project"; do
  [[ -z $(docker --context default ps -aq --filter "label=com.docker.compose.project=$project") &&
     -z $(docker --context default volume ls -q --filter "label=com.docker.compose.project=$project") &&
     -z $(docker --context default network ls -q --filter "label=com.docker.compose.project=$project") ]] ||
    { printf '%s\n' 'Existing project resources conflict with the rehearsal.' >&2; exit 2; }
done
for variant in a b migrate https interrupted; do
  if docker --context default image inspect "$REHEARSAL_IMAGES:$variant" >/dev/null 2>&1; then
    printf '%s\n' 'Existing image conflicts with the rehearsal.' >&2
    exit 2
  fi
done

# Keep GnuPG socket paths short while staging large build inputs on the worktree filesystem.
scratch=$(TMPDIR=/tmp mktemp -d)
build=$(mktemp -d "$root/.superpowers-rehearsal-XXXXXX")
caddy_pid=''
release_pid=''
created=()
cleanup() {
  local result=$? cleanup_status=0 project target tag
  trap - EXIT
  if [[ -n $release_pid ]]; then
    kill "$release_pid" 2>/dev/null || true
    wait "$release_pid" 2>/dev/null || true
  fi
  if [[ -n $caddy_pid ]]; then
    kill "$caddy_pid" 2>/dev/null || true
    wait "$caddy_pid" 2>/dev/null || true
  fi
  for project in "${created[@]}"; do
    target="$scratch/$project"
    gpgconf --homedir "$target/keyring" --kill gpg-agent >/dev/null 2>&1 || true
    ROZNAMA_IMAGE="$REHEARSAL_IMAGES:a" "$REHEARSAL_DOCKER" --context default compose \
      -p "$project" --env-file "$target/fixture.env" -f "$target/deploy/compose.yml" down --volumes --remove-orphans \
      >>"$log" 2>&1 || cleanup_status=1
  done
  for tag in interrupted https migrate b a; do
    if "$REHEARSAL_DOCKER" --context default image inspect "$REHEARSAL_IMAGES:$tag" >/dev/null 2>&1; then
      "$REHEARSAL_DOCKER" --context default image rm "$REHEARSAL_IMAGES:$tag" >>"$log" 2>&1 || cleanup_status=1
    fi
  done
  gpgconf --homedir "$scratch/keyring" --kill gpg-agent >/dev/null 2>&1 || true
  rm -rf -- "$scratch" "$build"
  if (( cleanup_status )); then
    printf '%s\n' 'Scoped rehearsal resource cleanup failed.' >&2
    exit 1
  fi
  exit "$result"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

mkdir "$scratch/bin" "$scratch/keyring"
export ROZNAMA_RELEASE_LOCK="$scratch/release.lock"
export XDG_CONFIG_HOME="$scratch/caddy-config" XDG_DATA_HOME="$scratch/caddy-data"
export REHEARSAL_HOST_TRACE="$scratch/host-trace"
cat >"$scratch/bin/docker" <<'SH'
#!/bin/bash
set -euo pipefail
map_ref() {
  case "$1" in
    ghcr.io/0-sayed/roznama@sha256:*) local suffix=${1##*[!0-9]}; case "$suffix" in
      *1) printf '%s:a' "$REHEARSAL_IMAGES" ;;
      *2) printf '%s:b' "$REHEARSAL_IMAGES" ;;
      *3) printf '%s:migrate' "$REHEARSAL_IMAGES" ;;
      *4) printf '%s:https' "$REHEARSAL_IMAGES" ;;
      *5) printf '%s:interrupted' "$REHEARSAL_IMAGES" ;;
      *) return 1 ;;
    esac ;;
    *) printf '%s' "$1" ;;
  esac
}
if [[ $1 == --context && $2 == default ]]; then shift 2; fi
case "$1 ${2:-}" in
  'image pull')
    "$REHEARSAL_DOCKER" --context default image inspect "$(map_ref "$3")" >/dev/null
    exit ;;
  'image inspect')
    set -- image inspect "$(map_ref "$3")" ;;
esac
if [[ -n ${ROZNAMA_IMAGE:-} ]]; then export ROZNAMA_IMAGE="$(map_ref "$ROZNAMA_IMAGE")"; fi
exec "$REHEARSAL_DOCKER" --context default "$@"
SH
cat >"$scratch/bin/systemctl" <<'SH'
#!/bin/bash
set -eu
case "$1" in
  is-active|start|stop|enable|disable) ;;
  *) exit 1 ;;
esac
for name in "$@"; do
  [[ $name != *.timer || $name == roznama-staging-dispatch.timer || $name == roznama-staging-backup.timer ]] ||
    exit 1
done
printf '%s\n' "$*" >>"$REHEARSAL_HOST_TRACE"
SH
chmod 0700 "$scratch/bin/"*
export PATH="$scratch/bin:$PATH"
cp -a .next/standalone "$build/standalone"
cp -a dist/jobs "$build/jobs"
cp -a drizzle "$build/drizzle"
cat >"$build/Dockerfile" <<'DOCKERFILE'
FROM roznama:t000
USER root
WORKDIR /app
RUN find /app -mindepth 1 -delete
COPY --chown=node:node standalone/ ./
COPY --chown=node:node jobs/ ./jobs/
COPY --chown=node:node drizzle/ ./drizzle/
USER node
ARG ROZNAMA_REVISION
ENV ROZNAMA_REVISION=${ROZNAMA_REVISION}
CMD ["node", "server.js"]
DOCKERFILE
revision() { printf '%040d' "$1"; }
ref() { printf 'ghcr.io/0-sayed/roznama@sha256:%064d' "$1"; }
image_build() {
  local variant=$1 seq=$2 dockerfile=$3 context=$4
  disk
  DOCKER_BUILDKIT=0 "$REHEARSAL_DOCKER" --context default build --network none --pull=false \
    --build-arg "ROZNAMA_REVISION=$(revision "$seq")" \
    --label "org.opencontainers.image.revision=$(revision "$seq")" -t "$REHEARSAL_IMAGES:$variant" \
    -f "$dockerfile" "$context" >>"$log" 2>&1
}
image_build a 1 "$build/Dockerfile" "$build"
image_build b 2 "$build/Dockerfile" "$build"
mkdir "$build/fail"
printf 'process.exitCode = 1;\n' >"$build/fail/migrate.cjs"
printf 'FROM %s:b\nCOPY --chown=node:node migrate.cjs /app/jobs/migrate.cjs\nARG ROZNAMA_REVISION\nENV ROZNAMA_REVISION=${ROZNAMA_REVISION}\n' \
  "$REHEARSAL_IMAGES" >"$build/fail/Dockerfile"
image_build migrate 3 "$build/fail/Dockerfile" "$build/fail"
cat >"$build/fail/https.cjs" <<'JS'
const { Server } = require('node:http');
const emit = Server.prototype.emit;
Server.prototype.emit = function (event, ...args) {
  if (event === 'request' && args[0].url === '/api/health' &&
    args[0].headers['x-roznama-rehearsal-https'] === '1') {
    args[1].writeHead(503).end('fixture HTTPS failure');
    return true;
  }
  return emit.call(this, event, ...args);
};
JS
printf 'FROM %s:b\nCOPY --chown=node:node https.cjs /app/https.cjs\nCOPY --chown=node:node drizzle/ /app/drizzle/\nARG ROZNAMA_REVISION\nENV ROZNAMA_REVISION=${ROZNAMA_REVISION} NODE_OPTIONS=--require=/app/https.cjs\n' \
  "$REHEARSAL_IMAGES" >"$build/fail/Dockerfile"
cp -a "$build/drizzle" "$build/fail/drizzle"
printf 'ALTER TABLE users ADD COLUMN t009_expand text;\n' >"$build/fail/drizzle/0006_t009_expand.sql"
jq '.entries += [(.entries[-1] | {idx:(.idx+1),version,when:(.when+1),tag:"0006_t009_expand",breakpoints})]' \
  "$build/drizzle/meta/_journal.json" >"$build/fail/drizzle/meta/_journal.json"
image_build https 4 "$build/fail/Dockerfile" "$build/fail"
cat >"$build/fail/migrate.cjs" <<'JS'
const { Client } = require('pg');
async function migrate() {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query('begin');
    await client.query('alter table t009_probe add column interrupted integer');
    await client.query('select pg_advisory_xact_lock(71909)');
    await client.query('select pg_sleep(180)');
    await client.query('commit');
  } finally {
    await client.end();
  }
}
migrate().catch(() => { process.exitCode = 1; });
JS
printf 'FROM %s:b\nCOPY --chown=node:node migrate.cjs /app/jobs/migrate.cjs\nARG ROZNAMA_REVISION\nENV ROZNAMA_REVISION=${ROZNAMA_REVISION}\n' \
  "$REHEARSAL_IMAGES" >"$build/fail/Dockerfile"
image_build interrupted 5 "$build/fail/Dockerfile" "$build/fail"

gpg --batch --homedir "$scratch/keyring" --passphrase '' --quick-generate-key \
  'Roznama T009 Offline Rehearsal' default default 1d >>"$log" 2>&1
fingerprint=$(gpg --batch --homedir "$scratch/keyring" --with-colons --list-secret-keys 2>/dev/null |
  awk -F: '$1=="fpr" && !printed++ {print $10}')
gpgconf --homedir "$scratch/keyring" --kill gpg-agent >/dev/null 2>&1
if [[ $mode == full ]]; then
  cat >"$scratch/Caddyfile" <<'CADDY'
{
  admin off
  auto_https disable_redirects
  skip_install_trust
}
https://127.0.0.1:13446 {
  bind 127.0.0.1
  tls internal
  reverse_proxy 127.0.0.1:13212 {
    header_up X-Roznama-Rehearsal-HTTPS 1
  }
}
https://127.0.0.1:13447 {
  bind 127.0.0.1
  tls internal
  reverse_proxy 127.0.0.1:13213 {
    header_up X-Roznama-Rehearsal-HTTPS 1
  }
}
CADDY
  caddy validate --config "$scratch/Caddyfile" --adapter caddyfile >>"$log" 2>&1
  caddy run --config "$scratch/Caddyfile" --adapter caddyfile >>"$log" 2>&1 &
  caddy_pid=$!
  export CURL_CA_BUNDLE="$XDG_DATA_HOME/caddy/pki/authorities/local/root.crt"
else
  openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=127.0.0.1 \
    -addext subjectAltName=IP:127.0.0.1 -keyout "$scratch/tls.key" -out "$scratch/tls.crt" >>"$log" 2>&1
  export CURL_CA_BUNDLE="$scratch/tls.crt"
  node --input-type=module - "$scratch" <<'JS' >>"$log" 2>&1 &
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:https';
const root = process.argv[2];
const tls = { key: readFileSync(root + '/tls.key'), cert: readFileSync(root + '/tls.crt') };
for (const [https, web] of [[13446, 13212], [13447, 13213]]) {
  createServer(tls, (req, res) => {
    if (req.url !== '/api/health') return res.writeHead(404).end();
    const upstream = request({
      hostname: '127.0.0.1', port: web, path: req.url,
      headers: { 'x-roznama-rehearsal-https': '1' },
    }, (response) => {
      res.writeHead(response.statusCode);
      response.pipe(res);
    });
    upstream.on('error', () => res.writeHead(502).end());
    upstream.end();
  }).listen(https, '127.0.0.1');
}
JS
  caddy_pid=$!
fi
for _ in {1..50}; do
  [[ ! -s $CURL_CA_BUNDLE ]] || break
  kill -0 "$caddy_pid" 2>/dev/null
  sleep 0.1
done
[[ -s $CURL_CA_BUNDLE ]]

prepare() {
  local project=$1 port=$2 tls_port=$3 password
  target="$scratch/$project"
  origin="https://127.0.0.1:$tls_port"
  password=$(openssl rand -hex 32)
  mkdir -p "$target"/{deploy,state,status,backups}
  # The release controller requires the keyring within the release root.
  cp -a "$scratch/keyring" "$target/keyring"
  cp "$root"/deploy/{active-database.sh,compose.yml,backup.sh,restore.sh} "$target/deploy/"
  printf '{"origin":"%s"}\n' "$origin" >"$target/state/bootstrap-ready"
  cat >"$target/fixture.env" <<CONF
APP_ORIGIN=$origin
BETTER_AUTH_URL=$origin
ROZNAMA_BIND_PORT=$port
POSTGRES_DB=$project
POSTGRES_USER=fixture
POSTGRES_PASSWORD=$password
DATABASE_URL=postgresql://fixture:$password@postgres/$project
ROZNAMA_STATUS_DIR=$target/status
ROZNAMA_BACKUP_MODE=local
ROZNAMA_BACKUP_DIR=$target/backups
BACKUP_GPG_HOME=$target/keyring
BACKUP_GPG_SIGNER=$fingerprint
BACKUP_GPG_RECIPIENT=$fingerprint
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
CALENDAR_FEED_SECRET=$(openssl rand -hex 32)
CONF
  ln "$target/fixture.env" "$target/.env"
  created+=("$project")
}
release="$root/deploy/release.sh"
apply() { bash "$release" apply "$target" "$project" "$port" "$origin" "$(revision "$1")" "$(ref "$1")" "$2"; }
reject() { if apply "$@" >>"$log" 2>&1; then printf '%s\n' 'A broken release succeeded.' >&2; return 1; fi; }
dc() { ROZNAMA_IMAGE="$(ref 1)" docker compose -p "$project" --env-file "$target/fixture.env" -f "$target/deploy/compose.yml" "$@"; }
query() { dc exec -T postgres psql -XAt -v ON_ERROR_STOP=1 -U fixture -d "$1" -qc "$2"; }
current_image() { "$REHEARSAL_DOCKER" --context default inspect "$(dc ps -q web)" --format '{{.Image}}'; }
image_id() { "$REHEARSAL_DOCKER" --context default image inspect "$REHEARSAL_IMAGES:$1" --format '{{.Id}}'; }
project="$final_project" port=13212
prepare "$project" "$port" 13446
apply 1 10 >>"$log"
[[ $(current_image) == "$(image_id a)" ]]
web=$(dc ps -q web)
apply 1 10 >>"$log"
[[ $(dc ps -q web) == "$web" ]]
database_container=$(dc ps -q postgres)
query "$project" 'create table t009_probe(value integer); insert into t009_probe values (29009);'
ledger=$(query "$project" 'select count(*) from drizzle.__drizzle_migrations')
[[ $ledger -gt 0 ]]
apply 2 11 >>"$log"
[[ $(current_image) == "$(image_id b)" && $(dc ps -q postgres) == "$database_container" ]]
state="$target/state/last-good.json"
jq -e --arg old "$(ref 1)" '.previousImage==$old and (.preUpgrade|endswith(".dump.gpg"))' "$state" >/dev/null
cp "$state" "$scratch/good"
for candidate in 3 4; do
  reject "$candidate" 12
  cmp "$scratch/good" "$state"
  [[ $(current_image) == "$(image_id b)" &&
     $(query "$project" 'select value from t009_probe') == 29009 &&
     $(query "$project" 'select count(*) from drizzle.__drizzle_migrations') == "$((ledger + (candidate == 4)))" ]]
  incident="$target/state/last-failed.json"
  jq -e --arg failed "$(ref "$candidate")" --arg prior "$(ref 2)" '.image==$failed and .previousImage==$prior' \
    "$incident" >/dev/null
  archive=$(jq -er .preUpgrade "$incident")
  [[ -s $target/backups/$archive && -s $target/backups/$archive.sig && ! -e $target/state/in-flight.json ]]
done
# The expand migration committed. The previous image must still serve and run jobs.
[[ $(query "$project" "select count(*) from information_schema.columns where table_name='users' and column_name='t009_expand'") == 1 ]]
curl -fsS "http://127.0.0.1:$port/api/health" | jq -e --arg revision "$(revision 2)" \
  '.status=="ok" and .database=="ready" and .revision==$revision' >/dev/null
bash "$release" job "$target" "$project" dispatch >>"$log"
printf '%s\n' 'Previous image and dispatch passed after the additive migration committed and web rolled back.'

# Kill the controller after the migration opens a real PostgreSQL transaction.
bash "$release" apply "$target" "$project" "$port" "$origin" "$(revision 5)" "$(ref 5)" 12 >>"$log" 2>&1 &
release_pid=$!
for _ in {1..100}; do
  held=$(query "$project" "select count(*) from pg_locks where locktype='advisory' and objid=71909 and granted")
  if [[ $held == 1 ]]; then break; fi
  kill -0 "$release_pid" 2>/dev/null
  sleep 0.2
done
[[ $held == 1 ]]
kill -KILL "$release_pid"
wait "$release_pid" 2>/dev/null || [[ $? == 137 ]]
release_pid=''
migrations=$(docker ps -q --no-trunc --filter "label=com.docker.compose.project=$project" \
  --filter label=com.docker.compose.service=migrate)
[[ $migrations =~ ^[a-f0-9]{64}$ ]]
docker inspect "$migrations" --format '{{.State.Running}}' | grep -qx true
timeout 90s bash "$release" apply "$target" "$project" "$port" "$origin" "$(revision 2)" "$(ref 2)" 11 >>"$log"
[[ -z $(docker ps -q --filter "label=com.docker.compose.project=$project" --filter label=com.docker.compose.service=migrate) &&
   $(current_image) == "$(image_id b)" &&
   $(query "$project" "select count(*) from information_schema.columns where table_name='t009_probe' and column_name='interrupted'") == 0 ]]
printf '%s\n' 'A killed controller left a running migration. Retry stopped it and PostgreSQL rolled back its transaction.'
ROZNAMA_IMAGE="$(ref 2)" POSTGRES_USER=fixture BACKUP_GPG_SIGNER="$fingerprint" bash "$target/deploy/restore.sh" \
  --env-file "$target/fixture.env" --project "$project" --keyring "$target/keyring" \
  --archive "$target/backups/$archive" --database roznama_restore_t009 >>"$log"
[[ $(query roznama_restore_t009 'select value from t009_probe') == 29009 &&
   $(query roznama_restore_t009 'select count(*) from drizzle.__drizzle_migrations') == "$ledger" ]]

project="$failed_project" port=13213
prepare "$project" "$port" 13447
reject 3 10
[[ -z $(dc ps --status running -q web) && -n $(dc ps -q postgres) && ! -e $target/state/last-good.json ]]
query "$project" 'create table t009_probe(value integer); insert into t009_probe values (29009);'
apply 1 11 >>"$log"
[[ $(current_image) == "$(image_id a)" && $(query "$project" 'select value from t009_probe') == 29009 ]]
jq -e '(.preUpgrade|endswith(".dump.gpg"))' "$target/state/last-good.json" >/dev/null
! grep -q fetch "$REHEARSAL_HOST_TRACE"
! grep -q '^Recovery failed\.' "$log"
printf '%s\n' 'T009 rehearsal passed: first release, repeat, upgrade, two rollbacks, signed restore, and first-release recovery.' | tee -a "$log"
