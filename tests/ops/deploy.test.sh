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
  ln -s fixture.env "$root/.fixture-link"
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
    if [[ -e $MOCK/leftover ]]; then echo fixture-migration; fi
    ;;
  'stop --time')
    [[ $3 == 10 && $4 == fixture-migration ]]
    echo stop-migration >>"$TRACE"
    [[ ! -e $MOCK/cannot-stop ]] || exit 1
    rm "$MOCK/leftover"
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
    else
      jq -n --arg id "$(cat "$MOCK/current")" '[{Image:$id,State:{Running:true},NetworkSettings:{Ports:{"3000/tcp":[{HostIp:"127.0.0.1",HostPort:"13210"}]}}}]'
    fi
    ;;
  'compose -p')
    shift 7
    case "$*" in
      'config --format json')
        jq -n --arg origin "$ORIGIN" --arg status "$ROOT/status" --arg root "$ROOT" --arg mode "${MODE:-local}" '{
          "x-roznama-backup":{
            ROZNAMA_BACKUP_MODE:$mode,ROZNAMA_BACKUP_DIR:($root+"/backups"),BACKUP_GPG_HOME:($root+"/gpg"),
            BACKUP_GPG_RECIPIENT:("0"*39+"7"),BACKUP_GPG_SIGNER:("0"*39+"7"),
            BACKUP_DESTINATION:(if $mode=="off-host" then "fixture:copy" else "" end),
            BACKUP_RCLONE_CONFIG:(if $mode=="off-host" then $root+"/rclone.conf" else "" end)
          },services:{web:{environment:{
          APP_ORIGIN:$origin,BETTER_AUTH_URL:$origin,DATABASE_URL:"postgresql://fixture:fixture@postgres/launch",BACKUP_STATUS_PATH:"/run/roznama/backup/status.json"},
          ports:[{host_ip:"127.0.0.1",published:"13210",target:3000}],
          volumes:[{source:$status,target:"/run/roznama/backup",read_only:true}]},postgres:{environment:{POSTGRES_USER:"fixture"}}}}'
        ;;
      'ps -aq web') [[ ! -s $MOCK/current ]] || echo fixture-web ;;
      'ps -aq postgres') [[ ! -e $MOCK/volume ]] || echo fixture-db ;;
      up*postgres)
        printf '%s\n' postgres >>"$TRACE"; touch "$MOCK/volume"
        ;;
      exec*postgres*)
        [[ ! -e $MOCK/db-missing ]]
        ;;
      "run --rm -T --no-deps --name $PROJECT-migrate migrate")
        printf 'migrate %s\n' "$ROZNAMA_IMAGE" >>"$TRACE"
        if [[ -e $MOCK/interrupted ]]; then touch "$MOCK/leftover"; exit 137; fi
        [[ ! -e $MOCK/migrate-fails ]]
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
  if [[ -s $MOCK/loopback-fails && $(cat "$MOCK/current") == $(cat "$MOCK/loopback-fails") ]]; then exit 7; fi
fi
printf '{"status":"ok","database":"ready","revision":"%s"}\n200' "$(cat "$MOCK/current")"
SH
cat >"$scratch/bin/systemctl" <<'SH'
#!/bin/bash
case "$1" in
  is-active) exit 0 ;;
  stop|start|enable|disable) printf 'timers %s\n' "$1" >>"$TRACE" ;;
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
apply() { bash "$release" apply "$ROOT" "$PROJECT" 13210 "$ORIGIN" "$@"; }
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
touch "$MOCK/port"
reject apply "$a" "$ref_a" 10
rm "$MOCK/port"
[[ ! -e $TRACE ]]

touch "$MOCK/migrate-fails"
reject apply "$a" "$ref_a" 10
[[ -e $MOCK/volume && ! -e $state && ! -e $attempt && ! -e $MOCK/current ]]
grep -qx stop-web "$TRACE"
rm "$MOCK/migrate-fails"
: >"$TRACE"
apply "$a" "$ref_a" 10
[[ $(head -n 1 "$TRACE") == "pull $ref_a" ]]
awk '/^snapshot$/{snap=NR} /^migrate /{migrate=NR} /^web /{web=NR} /^https$/{https=NR}
  END {exit !(snap && snap < migrate && migrate < web && web < https)}' "$TRACE"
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
grep -qx 'Failed candidate removed or previous web release recovered.' "$scratch/rejected"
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
rm "$MOCK/tls-outage"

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
jq -e --arg prev "$ref_a" '.previousImage==$prev and .sequence==11' "$state" >/dev/null
cp "$state" "$scratch/good"
jq -n --arg image "$ref_c" --arg previous "$ref_b" --arg sha "$c" \
  '{sha:$sha,image:$image,previousImage:$previous,preUpgrade:null,timers:[]}' >"$attempt"
echo "$c" >"$MOCK/current"
: >"$TRACE"
reject bash "$release" job "$ROOT" "$PROJECT" dispatch
[[ ! -s $TRACE ]]
apply "$b" "$ref_b" 11
no_change "$b"
[[ ! -e $attempt ]]
grep -qx "web $ref_b" "$TRACE"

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

(
  export ROOT="$scratch/production" PROJECT=roznama MODE=off-host
  : >"$TRACE"
  reject apply "$c" "$ref_c" 0
  [[ ! -s $TRACE ]]
  mv "$ROOT/state/bootstrap-ready" "$ROOT/state/bootstrap-pending"
  reject apply "$b" "$ref_b" 0
  [[ ! -s $TRACE ]]
)

(
  flock -x 9
  locked="$scratch/locked"
  touch "$locked"
  sleep 1
) 9>"$ROZNAMA_RELEASE_LOCK" &
locker=$!
while [[ ! -e $scratch/locked ]]; do sleep 0.01; done
: >"$TRACE"
apply "$b" "$ref_b" 11 &
contender=$!
sleep 0.2
[[ ! -s $TRACE ]]
wait "$locker" "$contender"
bash "$release" job "$ROOT" "$PROJECT" dispatch
grep -qx dispatch "$TRACE"
printf '%s\n' 'Release requests, order, rollback, reconciliation, promotion, locking and jobs passed.'
