#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
repo="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
scratch="$(mktemp -d)"
trap 'rm -rf -- "$scratch"' EXIT
mkdir "$scratch/bin" "$scratch/staging" "$scratch/production"
export PATH="$scratch/bin:$PATH" ROZNAMA_RELEASE_LOCK="$scratch/lock"
export ROZNAMA_STAGING_STATE="$scratch/staging/state/last-good.json"
export TRACE="$scratch/trace" MOCK="$scratch/mock"
mkdir "$MOCK"
for root in "$scratch/staging" "$scratch/production"; do
  mkdir "$root/deploy" "$root/state" "$root/status" "$root/backups"
  cp "$repo/deploy/active-database.sh" "$root/deploy/"
  touch "$root/deploy/compose.yml" "$root/fixture.env"
done
export ROOT="$scratch/staging" PROJECT=roznama_t009_test ORIGIN=https://fixture.invalid
a= a64= b= b64= c= c64=
printf -v a '%040d' 1; printf -v a64 '%064d' 1
printf -v b '%040d' 2; printf -v b64 '%064d' 2
printf -v c '%040d' 3; printf -v c64 '%064d' 3
ref_a="ghcr.io/0-sayed/roznama@sha256:$a64"
ref_b="ghcr.io/0-sayed/roznama@sha256:$b64"
ref_c="ghcr.io/0-sayed/roznama@sha256:$c64"
export ref_a ref_b ref_c a b c
cat >"$scratch/bin/docker" <<'SH'
#!/bin/bash
set -eu
case "$1 $2" in
  '--context default') shift 2 ;;
esac
case "$1 $2" in
  'ps -q')
    [[ " $* " == *" --filter label=com.docker.compose.project=$PROJECT "* ]]
    [[ " $* " == *" --filter label=com.docker.compose.service=migrate "* ]]
    if [[ -e $MOCK/leftover && ! -e $MOCK/created-migration ]]; then printf '%064d\n' 7; fi
    ;;
  'ps -aq')
    [[ " $* " == *" --filter label=com.docker.compose.project=$PROJECT "* ]]
    [[ " $* " == *" --filter label=com.docker.compose.service=migrate "* ]]
    if [[ -e $MOCK/leftover ]]; then printf '%064d\n' 7; fi
    ;;
  'stop --time')
    [[ $3 == 10 && $4 == "$(printf '%064d' 7)" ]]
    echo stop-migration >>"$TRACE"
    [[ ! -e $MOCK/cannot-stop ]] || exit 1
    rm -f -- "$MOCK/running-migration"
    ;;
  'rm -f')
    [[ $3 == "$(printf '%064d' 7)" && ! -e $MOCK/cannot-stop ]]
    rm -f -- "$MOCK/leftover" "$MOCK/created-migration"
    ;;
  'start --attach')
    [[ $3 == "$(printf '%064d' 7)" && -e $MOCK/leftover && -e $MOCK/created-migration ]]
    rm -- "$MOCK/created-migration"
    printf 'migrate %s\n' "$(cat "$MOCK/migration-image")" >>"$TRACE"
    if [[ -e $MOCK/interrupted ]]; then touch "$MOCK/running-migration"; exit 137; fi
    [[ ! -e $MOCK/migrate-fails ]]
    ;;
  'image inspect')
    ref=${3:-}
    case "$ref" in "$ref_a") rev=$a ;; "$ref_b") rev=$b ;; "$ref_c") rev=$c ;; *) exit 5 ;; esac
    jq -n --arg id "$rev" --arg rev "$rev" '[{Id:$id,Config:{Labels:{"org.opencontainers.image.revision":$rev}}}]'
    ;;
  'image pull')
    printf 'pull %s\n' "$3" >>"$TRACE"
    [[ ! -e $MOCK/pull-fails ]]
    ;;
  'volume ls')
    if [[ -e $MOCK/volume ]]; then echo "${PROJECT}_postgres-data"; fi
    ;;
  'volume inspect')
    jq -n --arg project "$PROJECT" '[{Labels:{"com.docker.compose.project":$project,"com.docker.compose.volume":"postgres-data"}}]'
    ;;
  'container inspect')
    if [[ $3 == fixture-db ]]; then
      jq -n --arg name "${PROJECT}_postgres-data" '[{Mounts:[{Type:"volume",Name:$name,Destination:"/var/lib/postgresql/data"}]}]'
    elif [[ $3 == "$(printf '%064d' 7)" ]]; then
      [[ -e $MOCK/leftover ]]
      case "$(cat "$MOCK/migration-image")" in "$ref_a") id=$a ;; "$ref_b") id=$b ;; "$ref_c") id=$c ;; esac
      state=exited
      if [[ -e $MOCK/created-migration ]]; then state=created; fi
      if [[ -e $MOCK/running-migration ]]; then state=running; fi
      jq -n --arg id "$id" --arg state "$state" '[{Image:$id,State:{Status:$state,ExitCode:0}}]'
    else
      jq -n --arg id "$(cat "$MOCK/current")" '[{Image:$id,State:{Running:true},NetworkSettings:{Ports:{"3000/tcp":[{HostIp:"127.0.0.1",HostPort:"13210"}]}}}]'
    fi
    ;;
  'compose -p')
    shift 7
    case "$*" in
      'config --format json'|'--profile host-config config --format json')
        jq -n --arg origin "$ORIGIN" --arg status "$ROOT/status" --arg root "$ROOT" --arg mode "${MODE:-local}" '{
          services:{"backup-config":{environment:{
            ROZNAMA_BACKUP_MODE:$mode,ROZNAMA_BACKUP_DIR:($root+"/backups"),BACKUP_GPG_HOME:($root+"/gpg"),
            BACKUP_GPG_RECIPIENT:("0"*39+"7"),BACKUP_GPG_SIGNER:("0"*39+"7"),
            BACKUP_DESTINATION:(if $mode=="off-host" then "fixture:copy" else "" end),
            BACKUP_RCLONE_CONFIG:(if $mode=="off-host" then $root+"/rclone.conf" else "" end)
          }},web:{environment:{
          APP_ORIGIN:$origin,BETTER_AUTH_URL:$origin,DATABASE_URL:"postgresql://fixture:fixture@postgres/launch",BACKUP_STATUS_PATH:"/run/roznama/backup/status.json"},
          ports:[{host_ip:"127.0.0.1",published:"13210",target:3000}],
          volumes:[{source:$status,target:"/run/roznama/backup",read_only:true}]},postgres:{environment:{POSTGRES_USER:"fixture"}}}}'
        ;;
      'ps -aq web') [[ ! -s $MOCK/current ]] || echo fixture-web ;;
      'ps -aq --no-trunc migrate')
        if [[ -e $MOCK/leftover ]]; then printf '%064d\n' 7; fi ;;
      'ps -aq postgres') [[ ! -e $MOCK/volume ]] || echo fixture-db ;;
      'up --no-start --no-deps --no-build --pull never --no-recreate migrate')
        printf '%s\n' "$ROZNAMA_IMAGE" >"$MOCK/migration-image"
        touch "$MOCK/leftover" "$MOCK/created-migration"
        ;;
      up*postgres)
        printf '%s\n' postgres >>"$TRACE"; touch "$MOCK/volume"
        ;;
      exec*postgres*)
        [[ ! -e $MOCK/db-missing ]]
        ;;
      up*web)
        [[ ! -e $MOCK/leftover ]]
        printf 'web %s\n' "$ROZNAMA_IMAGE" >>"$TRACE"
        case $ROZNAMA_IMAGE in "$ref_a") echo "$a" ;; "$ref_b") echo "$b" ;; "$ref_c") echo "$c" ;; esac >"$MOCK/current"
        ;;
      'stop -t 15 web')
        echo stop-web >>"$TRACE"; rm -f "$MOCK/current"
        ;;
      'run --rm -T --no-deps dispatch') echo dispatch >>"$TRACE" ;;
      'run --rm -T --no-deps fetch --live'|'run --rm -T --no-deps fetch --live --claim-only')
        printf 'job %s %s %s\n' "${ROZNAMA_DOCKER_TIMEOUT:-default}" "$ROZNAMA_IMAGE" "$*" >>"$TRACE"
        [[ ! -e $MOCK/fetch-fails ]]
        ;;
      *) echo "Unexpected compose operation" >&2; exit 74 ;;
    esac ;;
  *) echo "Unexpected docker operation" >&2; exit 74 ;;
esac
SH
cat >"$scratch/bin/curl" <<'SH'
#!/bin/bash
set -eu
url=${!#}
if [[ $url == https:* ]]; then
  echo https >>"$TRACE"
  [[ ! -e $MOCK/tls-outage ]] || exit 60
  if [[ -s $MOCK/wrong-revision && $(cat "$MOCK/current") == $(cat "$MOCK/wrong-revision") ]]; then
    printf '{"status":"ok","database":"ready","revision":"wrong"}\n200'
    exit 0
  fi
  if [[ -s $MOCK/https-fails && $(cat "$MOCK/current") == $(cat "$MOCK/https-fails") ]]; then
    printf '{"status":"ok","database":"failed"}\n200'
    exit 0
  fi
else
  echo loopback >>"$TRACE"
  if [[ -e $MOCK/once-loopback-fails ]]; then
    failed=$(cat "$MOCK/once-loopback-fails")
    printf '%s\n' "$((failed + 1))" >"$MOCK/once-loopback-fails"
    if (( failed < 4 )); then exit 7; fi
  fi
  if [[ -s $MOCK/loopback-fails && $(cat "$MOCK/current") == $(cat "$MOCK/loopback-fails") ]]; then exit 7; fi
fi
printf '{"status":"ok","database":"ready","revision":"%s"}\n200' "$(cat "$MOCK/current")"
SH
cat >"$scratch/bin/systemctl" <<'SH'
#!/bin/bash
case "$1" in
  is-active) [[ ! -e $MOCK/inactive-$3 ]] ;;
  stop|start|enable|disable)
    printf 'timers %s\n' "$*" >>"$TRACE"
    if [[ $1 == stop && -f $ROOT/state/in-flight.json ]]; then
      jq -c .timers "$ROOT/state/in-flight.json" >"$MOCK/saved-timers"
    fi
    ;;
  *) exit 74 ;;
esac
SH
cat >"$scratch/bin/ss" <<'SH'
#!/bin/bash
if [[ -e $MOCK/port ]] || [[ -s $MOCK/current ]]; then
  echo 'LISTEN 0 128 127.0.0.1:13210 0.0.0.0:*'
fi
SH
cat >"$scratch/backup.sh" <<'SH'
#!/bin/bash
set -eu
echo snapshot >>"$TRACE"
[[ ! -e $MOCK/backup-fails ]]
if [[ ${MODE:-} != off-host ]]; then [[ " $* " == *" --local-only "* ]]; fi
archive=roznama-2026-12-03T120000123456789-pre-upgrade.dump.gpg
echo encrypted >"$ROZNAMA_BACKUP_DIR/$archive"
echo signed >"$ROZNAMA_BACKUP_DIR/$archive.sig"
printf 'Verified encrypted backup: %s\n' "$archive"
SH
chmod 700 "$scratch/bin/"* "$scratch/backup.sh"
for root in "$scratch/staging" "$scratch/production"; do
  cp "$scratch/backup.sh" "$root/deploy/"
  mkdir "$root/gpg"
  touch "$root/rclone.conf"
  printf '{"origin":"https://fixture.invalid"}\n' >"$root/state/bootstrap-ready"
  # Every environment file created by this fixture is empty and contains no secrets.
  ln "$root/fixture.env" "$root/.env"
done
release="$repo/deploy/release.sh"
entry="$repo/deploy/cd-entrypoint.sh"
[[ -f $release && -f $entry ]] || { echo 'Missing T009 release entry points.' >&2; exit 1; }
state="$ROOT/state/last-good.json"
attempt="$ROOT/state/in-flight.json"
stage_timers=(roznama-staging-{dispatch,backup,fetch,manual-fetch}.timer)
apply() { bash "$release" apply "$ROOT" "$PROJECT" 13210 "$ORIGIN" "$@"; }
job() { bash "$release" job "$ROOT" "$PROJECT" "$1"; }
reject() { if "$@" >"$scratch/rejected" 2>&1; then echo "Expected rejection: $1" >&2; return 1; fi; }
no_change() { cmp "$scratch/good" "$state"; [[ $(cat "$MOCK/current") == "$1" ]]; }

for request in "latest $ref_a 1" "$a sha256:$a64 1 extra" "$a sha256:$a64 0"; do
  if printf '%s\n' "$request" | bash "$entry" staging; then exit 1; fi
done
if printf '%s\n\n' "$a sha256:$a64 1" | bash "$entry" staging; then exit 1; fi
if printf '%s' "$a sha256:$a64 1" | bash "$entry" staging; then exit 1; fi
if printf '%s\0 %s %s\n' "$a" "sha256:$a64" 1 | bash "$entry" staging; then exit 1; fi
reject bash "$entry" unknown
[[ ! -e $TRACE ]]
rm -- "$ROOT/.env"
ln -s fixture.env "$ROOT/.env"
reject apply "$a" "$ref_a" 10
grep -Fxq 'Deployment root is not provisioned or has unsafe ownership.' "$scratch/rejected"
[[ ! -e $TRACE ]]
rm -- "$ROOT/.env"
ln "$ROOT/fixture.env" "$ROOT/.env"
touch "$MOCK/port"
reject apply "$a" "$ref_a" 10
rm "$MOCK/port"
[[ ! -e $TRACE ]]

touch "$MOCK/migrate-fails"
reject apply "$a" "$ref_a" 10
[[ -e $MOCK/volume && ! -e $state && ! -e $attempt && ! -e $MOCK/current ]]
grep -qx stop-web "$TRACE"
grep -Fxq "timers disable --now ${stage_timers[*]}" "$TRACE" ||
  { printf '%s\n' 'First release rollback did not disable all four timers.' >&2; exit 1; }
rm "$MOCK/migrate-fails"
: >"$TRACE"
apply "$a" "$ref_a" 10
[[ $(head -n 1 "$TRACE") == "pull $ref_a" ]]
awk '/^snapshot$/{snap=NR} /^timers stop /{pause=NR} /^migrate /{migrate=NR}
  /^web /{web=NR} /^https$/{https=NR} /^timers enable /{enable=NR}
  END {exit !(snap && snap < pause && pause < migrate && migrate < web && web < https && https < enable)}' "$TRACE"
grep -Fxq "timers stop ${stage_timers[*]}" "$TRACE"
grep -Fxq "timers enable --now ${stage_timers[*]:0:2}" "$TRACE"
if grep -q "^timers enable.*fetch" "$TRACE"; then exit 1; fi
jq -e --arg id "$a" --arg image "$ref_a" '.sha==$id and .image==$image and .sequence==10 and (.preUpgrade|endswith(".gpg"))' "$state" >/dev/null
cp "$state" "$scratch/good"
: >"$TRACE"
apply "$a" "$ref_a" 10
reject apply "$b" "$ref_b" 9
reject apply "$b" "$ref_b" 10
no_change "$a"
if grep -Eq '^(migrate|web|pull|snapshot)' "$TRACE"; then exit 1; fi

for phase in pull backup db; do
  : >"$TRACE"
  failure="$MOCK/$phase-fails"
  [[ $phase != db ]] || failure="$MOCK/db-missing"
  touch "$failure"
  reject apply "$b" "$ref_b" 11
  rm "$failure"
  no_change "$a"
  if grep -Eq '^(migrate|web)' "$TRACE"; then exit 1; fi
done
touch "$MOCK/migrate-fails"
reject apply "$b" "$ref_b" 11
rm "$MOCK/migrate-fails"
no_change "$a"
[[ ! -e $attempt ]]
grep -qx 'Release state reconciled.' "$scratch/rejected"
echo "$b" >"$MOCK/https-fails"
reject apply "$b" "$ref_b" 11
rm "$MOCK/https-fails"
no_change "$a"
[[ ! -e $attempt ]]

echo "$b" >"$MOCK/wrong-revision"
reject apply "$b" "$ref_b" 11
rm "$MOCK/wrong-revision"
no_change "$a"
touch "$MOCK/tls-outage"
reject apply "$b" "$ref_b" 11
no_change "$a"
bash "$release" job "$ROOT" "$PROJECT" backup
bash "$release" job "$ROOT" "$PROJECT" dispatch
job fetch
job manual-fetch
grep -Fxq "job 12m $ref_a run --rm -T --no-deps fetch --live" "$TRACE"
grep -Fxq "job 12m $ref_a run --rm -T --no-deps fetch --live --claim-only" "$TRACE"
touch "$MOCK/fetch-fails"
reject job fetch
grep -Fxq 'Scheduled source fetch failed.' "$scratch/rejected"
reject job manual-fetch
grep -Fxq 'Manual source fetch claim failed.' "$scratch/rejected"
rm "$MOCK/fetch-fails"
rm "$MOCK/tls-outage"

printf '%s\n' "$a" >"$MOCK/loopback-fails"
: >"$TRACE"
for name in fetch manual-fetch; do
  reject job "$name"
  grep -Fxq 'Active release is not ready for jobs.' "$scratch/rejected"
done
if grep -q '^job ' "$TRACE"; then exit 1; fi
rm "$MOCK/loopback-fails"

touch "$MOCK/interrupted"
: >"$TRACE"
reject apply "$b" "$ref_b" 11
rm "$MOCK/interrupted"
no_change "$a"
[[ ! -e $attempt && ! -e $MOCK/leftover ]]
awk '/^stop-migration$/{stop=NR} /^web /{web=NR}
  END {exit !(stop && stop < web)}' "$TRACE"

touch "$MOCK/leftover" "$MOCK/cannot-stop"
reject apply "$b" "$ref_b" 11
no_change "$a"
[[ -e $MOCK/leftover ]]
rm "$MOCK/cannot-stop"
: >"$TRACE"
apply "$b" "$ref_b" 11
[[ ! -e $MOCK/leftover && $(head -n 1 "$TRACE") == stop-migration ]]
grep -Fxq "timers stop ${stage_timers[*]}" "$TRACE"
for unit in "${stage_timers[@]}"; do grep -Fxq "timers start $unit" "$TRACE"; done
jq -e '. == ["roznama-staging-dispatch.timer","roznama-staging-backup.timer",
  "roznama-staging-fetch.timer","roznama-staging-manual-fetch.timer"]' "$MOCK/saved-timers" >/dev/null
jq -e --arg prev "$ref_a" '.previousImage==$prev and .sequence==11' "$state" >/dev/null
cp "$state" "$scratch/good"
jq -n --arg image "$ref_c" --arg previous "$ref_b" --arg sha "$c" \
  '{sha:$sha,image:$image,previousImage:$previous,preUpgrade:null,
    timers:["roznama-staging-dispatch.timer","roznama-staging-backup.timer"]}' >"$attempt"
echo "$c" >"$MOCK/current"
: >"$TRACE"
for name in dispatch fetch manual-fetch; do
  reject job "$name"
  grep -Fxq 'No settled release for job.' "$scratch/rejected"
done
[[ ! -s $TRACE ]]
apply "$b" "$ref_b" 11
no_change "$b"
[[ ! -e $attempt ]]
grep -qx "web $ref_b" "$TRACE"
grep -Fxq "timers stop ${stage_timers[*]}" "$TRACE"
diff -u <(printf 'timers start %s\n' "${stage_timers[@]:0:2}") <(grep '^timers start ' "$TRACE")

# The candidate can lose local readiness after last good is written but before the
# attempt is cleared. Recovery must restore the original last-good state.
jq -n --arg image "$ref_c" --arg previous "$ref_b" --arg sha "$c" \
  --slurpfile previousGood "$state" \
  '{sha:$sha,image:$image,sequence:12,previousImage:$previous,preUpgrade:null,
    timers:[],previousGood:$previousGood[0]}' >"$attempt"
jq 'del(.timers,.previousGood)' "$attempt" >"$state"
echo "$c" >"$MOCK/current"
printf '%s\n' "$c" >"$MOCK/loopback-fails"
apply "$b" "$ref_b" 11
rm "$MOCK/loopback-fails"
no_change "$b"
[[ ! -e $attempt ]]

# A created container can be the target of a late Docker start request.
touch "$MOCK/leftover" "$MOCK/created-migration"
: >"$TRACE"
apply "$b" "$ref_b" 11
[[ ! -e $MOCK/leftover ]]
if docker start --attach "$(printf '%064d' 7)" >/dev/null 2>&1; then
  printf '%s\n' 'Recovery left a migration container that could still start.' >&2
  exit 1
fi

# A same-image retry that failed migration still owes the saved timers a restart.
: >"$TRACE"
printf '0\n' >"$MOCK/once-loopback-fails"
touch "$MOCK/migrate-fails" "$MOCK/inactive-roznama-staging-manual-fetch.timer"
reject apply "$b" "$ref_b" 11
rm -- "$MOCK/migrate-fails" "$MOCK/once-loopback-fails" "$MOCK/inactive-roznama-staging-manual-fetch.timer"
no_change "$b"
[[ ! -e $attempt ]]
diff -u <(printf 'timers start %s\n' "${stage_timers[@]:0:3}") <(grep '^timers start ' "$TRACE")

# A sync error after the last-good rename must leave the running and recorded
# images in agreement once recovery clears the attempt.
cat >"$scratch/bin/sync" <<'SH'
#!/bin/bash
set -eu
if [[ ${!#} == "$ROOT/state" && -e $MOCK/fail-publish-sync ]] &&
   jq -e --arg sha "$c" '.sha == $sha' "$ROOT/state/last-good.json" >/dev/null 2>&1; then
  rm -- "$MOCK/fail-publish-sync"
  exit 1
fi
exec /usr/bin/sync "$@"
SH
chmod 700 "$scratch/bin/sync"
touch "$MOCK/fail-publish-sync"
reject apply "$c" "$ref_c" 12
[[ ! -e $MOCK/fail-publish-sync && ! -e $attempt ]]
recorded=$(jq -r '.sha' "$state")
[[ $recorded == "$(cat "$MOCK/current")" ]]
bash "$release" job "$ROOT" "$PROJECT" dispatch

(
  export ROOT="$scratch/production" PROJECT=roznama MODE=off-host
  : >"$TRACE"
  reject apply "$a" "$ref_a" 0
  [[ ! -s $TRACE ]]
  mv "$ROOT/state/bootstrap-ready" "$ROOT/state/bootstrap-pending"
  reject apply "$b" "$ref_b" 0
  [[ ! -s $TRACE ]]
)

# Probe the real lock before the contender can wait.
cat >"$scratch/bin/flock" <<'SH'
#!/bin/bash
set -eu
if [[ $* == '-w 900 -x 9' ]]; then
  if /usr/bin/flock -nx 9; then
    touch "$MOCK/lock-was-free"
    exit 1
  fi
  touch "$MOCK/contender-blocked"
fi
exec /usr/bin/flock "$@"
SH
chmod 700 "$scratch/bin/flock"
: >"$TRACE"
(
  /usr/bin/flock -x 9
  bash "$release" job "$ROOT" "$PROJECT" dispatch 9>&- &
  contender=$!
  result=0
  timeout 8 bash -c 'until [[ -e $MOCK/contender-blocked || -e $MOCK/lock-was-free ]]; do sleep 0.02; done' || result=1
  [[ -e $MOCK/contender-blocked && ! -e $MOCK/lock-was-free && ! -s $TRACE ]] || result=1
  /usr/bin/flock -u 9
  wait "$contender" || result=1
  exit "$result"
) 9<>"$ROZNAMA_RELEASE_LOCK"
grep -qx dispatch "$TRACE"
printf '%s\n' 'Release requests, order, rollback, reconciliation, promotion, locking and jobs passed.'
