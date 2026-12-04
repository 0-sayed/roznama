#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
export TZ=Asia/Riyadh

script_dir="$(cd -- "$(dirname -- "$0")" && pwd)"
source "$script_dir/host-lib.sh"
action=${1:-} root=${2:-} project=${3:-}
[[ $root == /* && $project =~ ^[a-z0-9][a-z0-9_]{0,61}$ ]] || fail 'Invalid release target.'
case "$action" in
  apply) [[ $# == 8 ]] || fail 'Invalid release arguments.' ;;
  job) [[ $# == 4 && $4 =~ ^(backup|dispatch|fetch|manual-fetch)$ ]] || fail 'Invalid release job.' ;;
  *) fail 'Invalid release operation.' ;;
esac

env_file="$root/.env"
state="$root/state"
good="$state/last-good.json"
attempt="$state/in-flight.json"
ready="$state/bootstrap-ready"
staging_state="${ROZNAMA_STAGING_STATE:-/opt/roznama-staging/state/last-good.json}"
lock="${ROZNAMA_RELEASE_LOCK:-/run/lock/roznama-cd.lock}"
owned_path dir "$root" && owned_path dir "$root/deploy" && owned_path dir "$state" &&
  owned_path file "$root/deploy/compose.yml" && private_file "$env_file" && private_file "$ready" ||
  fail 'Deployment root is not provisioned or has unsafe ownership.'
open_lock "$lock" || fail 'Cannot acquire the deployment lock.'
source "$script_dir/active-database.sh"
for record in "$good" "$attempt"; do
  if [[ -e $record || -L $record ]]; then
    private_file "$record" || fail 'Release state has unsafe ownership.'
  fi
done

origin=$(jq -er '.origin | select(type=="string")' "$ready" 2>/dev/null) || fail 'Invalid bootstrap record.'
[[ $origin =~ ^https://[a-zA-Z0-9]([a-zA-Z0-9.-]*[a-zA-Z0-9])?(:[0-9]{1,5})?$ ]] ||
  fail 'Invalid release origin.'
if [[ $project == roznama ]]; then
  timers=(roznama-{dispatch,backup}.timer)
else
  timers=(roznama-staging-{dispatch,backup,fetch,manual-fetch}.timer)
fi
image_pattern='^ghcr\.io/0-sayed/roznama@sha256:[a-f0-9]{64}$'
image_is_valid() { [[ $1 =~ $image_pattern ]]; }
read_record() {
  jq -ce --arg image "$image_pattern" '
    select((.sha | type=="string" and test("^[a-f0-9]{40}$")) and
      (.attemptId == null or (.attemptId | type=="string" and test("^[a-f0-9-]{36}$"))) and
      (.image | type=="string" and test($image)) and
      (.previousImage == null or (.previousImage | type=="string" and test($image))) and
      (.preUpgrade == null or (.preUpgrade | type=="string" and
        test("^roznama-[0-9-]+T[0-9]{15}-pre-upgrade\\.dump\\.gpg$"))))
  ' "$1" 2>/dev/null
}
read_good() {
  good_record='' good_sequence=0 previous=''
  if [[ -e $good || -L $good ]]; then
    private_file "$good" && good_record=$(read_record "$good") || return 1
    good_sequence=$(jq -er '.sequence | select(type=="number" and . >= 0 and . <= 999999999 and floor == .)' <<<"$good_record") ||
      return 1
    previous=$(jq -r '.image' <<<"$good_record")
  fi
}
read_good || fail 'Invalid last-good release record or sequence.'
candidate=''
compose() {
  ROZNAMA_IMAGE="$image" docker_local compose -p "$project" --env-file "$env_file" -f "$root/deploy/compose.yml" "$@"
}
inspect_id() {
  docker_local image inspect "$1" 2>/dev/null | jq -er '.[0].Id | select(type=="string" and length>0)' 2>/dev/null
}
container_id() {
  local result
  result=$(compose ps -aq "$1" 2>/dev/null) || return 1
  [[ $result != *$'\n'* ]] || return 1
  printf '%s' "$result"
}
status_probe() {
  local url=$1 revision=${2:-} body
  body=$(curl --silent --noproxy '*' --max-time 5 --max-filesize 8192 --write-out '\n%{http_code}' "$url" 2>/dev/null) || return 1
  [[ ${body##*$'\n'} == 200 ]] || return 1
  jq -e --arg revision "$revision" '
    type=="object" and .status=="ok" and .database=="ready" and
    ($revision=="" or .revision==$revision)
  ' <<<"${body%$'\n'*}" >/dev/null 2>&1
}
wait_for_readiness() {
  local count
  for count in 1 2 3 4; do
    if status_probe "$@"; then return 0; fi
    if [[ $count != 4 ]]; then sleep 1; fi
  done
  return 1
}
locally_healthy() {
  local running expected actual
  running=$(container_id web) && [[ -n $running ]] || return 1
  expected=$(inspect_id "$image") || return 1
  actual=$(docker_local container inspect "$running" 2>/dev/null |
    jq -er '.[0] | select(.State.Running) | .Image' 2>/dev/null) || return 1
  [[ $actual == "$expected" ]] || return 1
  wait_for_readiness "http://127.0.0.1:$port/api/health"
}
running_migrations() {
  docker_local ps -q --filter "label=com.docker.compose.project=$project" \
    --filter label=com.docker.compose.service=migrate
}
settle_migrations() {
  local outstanding
  local -a containers
  outstanding=$(migration_containers) || return 1
  if [[ -n $outstanding ]]; then
    mapfile -t containers <<<"$outstanding"
    docker_local stop --time 10 "${containers[@]}" >/dev/null 2>&1 || true
    docker_local rm -f "${containers[@]}" >/dev/null 2>&1 || true
    outstanding=$(migration_containers) || return 1
    [[ -z $outstanding ]]
  fi
}
migration_containers() {
  docker_local ps -aq --no-trunc --filter "label=com.docker.compose.project=$project" \
    --filter label=com.docker.compose.service=migrate
}
run_migration() {
  local id expected
  # A surviving Compose client can only create a container. A delayed
  # Docker start targets this exact ID, which recovery removes.
  compose up --no-start --no-deps --no-build --pull never --no-recreate migrate || return 1
  id=$(compose ps -aq --no-trunc migrate) && [[ $id =~ ^[a-f0-9]{64}$ ]] || return 1
  expected=$(inspect_id "$image") || return 1
  docker_local container inspect "$id" |
    jq -e --arg expected "$expected" '.[0] | .Image==$expected and .State.Status=="created"' >/dev/null || return 1
  docker_local start --attach "$id" || return 1
  docker_local container inspect "$id" |
    jq -e '.[0].State | .Status=="exited" and .ExitCode==0' >/dev/null
}
timer() { timeout --kill-after=5s 25s systemctl "$@" >/dev/null 2>&1; }
restore_timers() {
  local timer_name
  for timer_name in "$@"; do
    timer start "$timer_name" || return 1
  done
}
configured_port() {
  jq -er '.services.web.ports | select(length == 1) | .[0] |
    select(.host_ip == "127.0.0.1" and .target == 3000) | .published | tostring' <<<"$configuration"
}
read_configuration() {
  # Keep service configuration and interpolation values out of stdout and stderr.
  local key
  local -a backup_keys=(ROZNAMA_BACKUP_MODE ROZNAMA_BACKUP_DIR BACKUP_GPG_HOME BACKUP_GPG_RECIPIENT
    BACKUP_GPG_SIGNER BACKUP_DESTINATION BACKUP_RCLONE_CONFIG)
  unset "${backup_keys[@]}"
  configuration=$(compose --profile host-config config --format json 2>/dev/null) || return 1
  jq -e --arg origin "$origin" --arg status "$root/status" '
    .services.web |
    .environment.APP_ORIGIN == $origin and .environment.BETTER_AUTH_URL == $origin and
    any(.volumes[]; .source == $status and .target == "/run/roznama/backup" and .read_only == true)
  ' <<<"$configuration" >/dev/null 2>&1 || return 1

  actual_port=$(configured_port 2>/dev/null) || return 1
  [[ $actual_port =~ ^[0-9]{1,5}$ ]] || return 1
  if [[ -v port && $port != "$actual_port" ]]; then return 1; fi
  port=$actual_port
  POSTGRES_USER=$(jq -er '.services.postgres.environment.POSTGRES_USER' <<<"$configuration") || return 1
  [[ $POSTGRES_USER =~ ^[a-zA-Z_][a-zA-Z0-9_]{0,62}$ ]] || return 1
  for key in "${backup_keys[@]}"; do
    local value
    value=$(jq -er --arg key "$key" '.services["backup-config"].environment[$key] |
      select(type=="string" and (test("[\u0000\r\n]") | not))' <<<"$configuration" 2>/dev/null) || return 1
    printf -v "$key" '%s' "$value"
  done
  export POSTGRES_USER "${backup_keys[@]}"
  export ROZNAMA_STATUS_DIR="$root/status"
  owned_path dir "$ROZNAMA_STATUS_DIR" &&
    [[ ${ROZNAMA_BACKUP_DIR:-} == "$root/backups" && ${BACKUP_GPG_HOME:-} == "$root/"* &&
       ${BACKUP_GPG_RECIPIENT:-} =~ ^([a-fA-F0-9]{40}|[a-fA-F0-9]{64})$ &&
       ${BACKUP_GPG_SIGNER:-} =~ ^([a-fA-F0-9]{40}|[a-fA-F0-9]{64})$ ]] &&
    owned_path dir "$ROZNAMA_BACKUP_DIR" && owned_path dir "$BACKUP_GPG_HOME" || return 1
  backup_args=(--project "$project" --env-file "$env_file")
  case "${ROZNAMA_BACKUP_MODE:-off-host}" in
    local)
      [[ $project != roznama && -z ${BACKUP_DESTINATION:-}${BACKUP_RCLONE_CONFIG:-} ]] || return 1
      backup_args+=(--local-only)
      ;;
    off-host)
      [[ ${BACKUP_DESTINATION:-} == *:* && -n ${BACKUP_DESTINATION##*:} &&
         ${BACKUP_RCLONE_CONFIG:-} == /* ]] && private_file "$BACKUP_RCLONE_CONFIG" || return 1
      ;;
    *) return 1 ;;
  esac
}
backup() {
  ROZNAMA_IMAGE="$image" timeout --kill-after=10s 600s bash "$root/deploy/backup.sh" "${backup_args[@]}" "$@"
}
reconcile() {
  local saved old saved_image schedule name prior published expected saved_prior committed=false
  local -a restart=()
  settle_migrations || return 1
  saved=$(read_record "$attempt") || return 1
  # A failed directory sync can leave the new record visible after rename.
  read_good || return 1
  old=$(jq -r '.previousImage // empty' <<<"$saved")
  saved_image=$(jq -r '.image' <<<"$saved")
  published=$(jq -cS . <<<"${good_record:-null}") || return 1
  expected=$(jq -cS 'del(.timers,.previousGood)' <<<"$saved") || return 1
  saved_prior=$(jq -cS '.previousGood' <<<"$saved") || return 1
  schedule=$(jq -er '
    .timers | select(type=="array" and length <= ($ARGS.positional | length) and
      all(.[]; . as $name | any($ARGS.positional[]; . == $name))) | join("\n")
  ' --args "${timers[@]}" <<<"$saved") || return 1
  image=$saved_image
  if [[ $published == "$expected" && $published != "$saved_prior" ]]; then
    if locally_healthy; then
      sync -- "$state" || return 1
      rm -- "$attempt" && sync -- "$state" || return 1
      return 0
    fi
    committed=true
  fi

  timer stop "${timers[@]}" || return 1
  jq 'del(.previousGood)' <<<"$saved" | atomic_write "$state/last-failed.json" || return 1
  if [[ -z $old ]] && { [[ -z $previous ]] || "$committed"; }; then
    if [[ $project != roznama ]]; then timer disable --now "${timers[@]}" || return 1; fi
    compose stop -t 15 web >/dev/null 2>&1 || return 1
    if "$committed"; then
      rm -- "$good" || return 1
      good_record='' previous=''
    fi
    rm -- "$attempt" && sync -- "$state" || return 1
    return 0
  fi
  prior=$good_record
  if "$committed"; then
    prior=$(jq -ce '.previousGood' <<<"$saved" | read_record /dev/stdin) || prior=''
  fi
  if [[ $old == "$(jq -r '.image' <<<"$prior")" ]] && image_is_valid "$old"; then
    image=$old
    if compose up -d --wait --wait-timeout 90 --no-deps web >/dev/null 2>&1 && locally_healthy; then
      while IFS= read -r name; do
        if [[ -n $name ]]; then restart+=("$name"); fi
      done <<<"$schedule"
      if restore_timers "${restart[@]}" &&
        { ! "$committed" || jq . <<<"$prior" | atomic_write "$good"; }; then
        good_record=$prior previous=$old
        good_sequence=$(jq -r '.sequence' <<<"$prior")
        rm -- "$attempt" && sync -- "$state" || return 1
        return 0
      fi
    fi
  fi
  timer stop "${timers[@]}" || true
  compose stop -t 15 web >/dev/null 2>&1 || true
  return 1
}

if [[ $action == job ]]; then
  [[ ! -e $attempt && -n $good_record ]] || fail 'No settled release for job.'
  image=$previous
  outstanding=$(running_migrations) && [[ -z $outstanding ]] &&
    read_configuration && locally_healthy || fail 'Active release is not ready for jobs.'
  case "$4" in
    backup) backup ;;
    dispatch) compose run --rm -T --no-deps dispatch >/dev/null 2>&1 || fail 'Dispatch failed.' ;;
    # Fetch jobs hold the lock, so they finish within the 900s lock wait of other jobs.
    fetch)
      ROZNAMA_DOCKER_TIMEOUT=12m compose run --rm -T --no-deps fetch --live >/dev/null 2>&1 ||
        fail 'Scheduled source fetch failed.'
      ;;
    manual-fetch)
      ROZNAMA_DOCKER_TIMEOUT=12m compose run --rm -T --no-deps fetch --live --claim-only >/dev/null 2>&1 ||
        fail 'Manual source fetch claim failed.'
      ;;
  esac
  exit
fi

port=$4 sha=$6 candidate=$7 sequence=$8
[[ $port =~ ^[0-9]{1,5}$ && $sha =~ ^[a-f0-9]{40}$ && $sequence =~ ^(0|[1-9][0-9]{0,8})$ ]] &&
  image_is_valid "$candidate" && [[ -z $5 || $5 == "$origin" ]] || fail 'Invalid release request.'
if [[ $project == roznama ]]; then
  [[ $sequence == 0 ]] && private_file "$staging_state" || fail 'Production requires a staged release.'
  [[ ! -e ${staging_state%/*}/in-flight.json && ! -L ${staging_state%/*}/in-flight.json ]] ||
    fail 'Resolve the unfinished staging release before promotion.'
  staged=$(read_record "$staging_state") || fail 'Invalid staging release state.'
  jq -e --arg sha "$sha" --arg image "$candidate" '.sha==$sha and .image==$image' <<<"$staged"     >/dev/null || fail 'Production request does not match staging last good.'
else
  [[ $sequence != 0 ]] || fail 'Staging requires a CI run number.'
fi

image=$candidate
read_configuration || fail 'Release configuration does not match the target.'
settle_migrations || fail 'A migration container could not be removed. Web was left unchanged.'
if [[ -e $attempt ]]; then
  reconcile || fail 'Existing release recovery failed. Web is unavailable. Inspect the archive and state.'
fi
image=$candidate
if [[ -n $good_record && $project != roznama ]]; then
  (( sequence >= good_sequence )) || fail 'An older CI run cannot replace staging.'
  if (( sequence == good_sequence )); then
    jq -e --arg sha "$sha" --arg image "$image" '.sha==$sha and .image==$image' <<<"$good_record" >/dev/null ||
      fail 'The healthy CI sequence already names a different release.'
  fi
fi
if [[ $image == "$previous" && $sha == "$(jq -r '.sha' <<<"$good_record")" ]] && locally_healthy; then
  wait_for_readiness "$origin/api/health" "$sha" || fail 'HTTPS did not serve the expected revision.'
  if (( sequence > good_sequence )); then
    jq --argjson sequence "$sequence" '.sequence=$sequence' <<<"$good_record" | atomic_write "$good"
  fi
  printf '%s\n' 'Release already healthy.'
  exit
fi

web=$(container_id web) || fail 'Cannot identify project web container.'
owns_loopback_port "$port" "$web" || fail 'An unrelated listener owns the target port.'
volume="${project}_postgres-data"
volumes=$(docker_local volume ls --format '{{.Name}}' 2>/dev/null) || fail 'Cannot list database volumes.'
existing=false
if grep -Fxq -- "$volume" <<<"$volumes"; then
  existing=true
  docker_local volume inspect "$volume" 2>/dev/null |
    jq -e --arg project "$project" '
      .[0].Labels | .["com.docker.compose.project"]==$project and .["com.docker.compose.volume"]=="postgres-data"
    ' >/dev/null || fail 'Database volume belongs to a different project.'
fi
postgres=$(container_id postgres) || fail 'Cannot identify project PostgreSQL container.'
if [[ -n $postgres ]]; then
  "$existing" && docker_local container inspect "$postgres" 2>/dev/null |
    jq -e --arg volume "$volume" '
      any(.[0].Mounts[]; .Type=="volume" and .Name==$volume and .Destination=="/var/lib/postgresql/data")
    ' >/dev/null || fail 'Project PostgreSQL uses an unexpected data mount.'
fi
docker_local image pull "$image" >/dev/null 2>&1 || fail 'Candidate digest pull failed.'
docker_local image inspect "$image" 2>/dev/null |
  jq -e --arg sha "$sha" '.[0].Config.Labels["org.opencontainers.image.revision"] == $sha' >/dev/null ||
  fail 'Candidate revision does not match the tested commit.'
# Preserve an existing PostgreSQL container and its environment.
compose up -d --wait --wait-timeout 65 --no-recreate --no-build --pull never postgres >/dev/null 2>&1 ||
  fail 'PostgreSQL did not become ready.'
pre_upgrade=''
if "$existing"; then
  database=$(read_active_database compose) || fail 'Cannot determine the active database.'
  compose exec -T postgres psql -XAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$database" -qc 'select 1'     >/dev/null 2>&1 || fail 'Existing volume does not contain the accessible active database.'
  result=$(backup --snapshot 2>/dev/null) || fail 'Pre-upgrade backup failed.'
  pre_upgrade=${result#Verified encrypted backup: }
  [[ $pre_upgrade =~ ^roznama-[0-9-]+T[0-9]{15}-pre-upgrade\.dump\.gpg$ &&
     -s $ROZNAMA_BACKUP_DIR/$pre_upgrade && -s $ROZNAMA_BACKUP_DIR/$pre_upgrade.sig ]] ||
    fail 'Pre-upgrade backup did not publish a verified archive.'
fi

permitted=()
for name in "${timers[@]}"; do
  if timer is-active --quiet "$name"; then permitted+=("$name"); fi
done
timer_state='[]'
if (( ${#permitted[@]} )); then timer_state=$(printf '%s\n' "${permitted[@]}" | jq -Rsc 'split("\n")[:-1]'); fi
read -r attempt_id </proc/sys/kernel/random/uuid || fail 'Cannot identify release attempt.'
jq -n --arg id "$attempt_id" --arg sha "$sha" --arg image "$candidate" --arg previous "$previous" --arg snapshot "$pre_upgrade" \
  --argjson sequence "$sequence" --argjson timers "$timer_state" --argjson prior "${good_record:-null}" '
    {attemptId:$id,sha:$sha,image:$image,sequence:$sequence,timers:$timers,previousGood:$prior,
     previousImage:($previous | select(length>0) // null),preUpgrade:($snapshot | select(length>0) // null)}
  ' | atomic_write "$attempt" || fail 'Cannot record release attempt.'

cleanup_attempt() {
  local result=$?
  trap - EXIT
  trap '' HUP INT TERM
  if [[ -e $attempt ]]; then
    if reconcile; then
      printf '%s\n' 'Release state reconciled.' >&2
    else
      printf '%s\n' 'Recovery failed. Inspect the release state and verified archive.' >&2
    fi
  fi
  exit "$result"
}
trap cleanup_attempt EXIT
trap 'exit 1' HUP INT TERM
timer stop "${timers[@]}" || fail 'Cannot pause deployment timers.'
run_migration >/dev/null 2>&1 || fail 'Candidate migration failed.'
settle_migrations || fail 'A migration container could not be removed. Web was left unchanged.'
compose up -d --wait --wait-timeout 90 --no-deps web >/dev/null 2>&1 || fail 'Candidate web startup failed.'
locally_healthy && wait_for_readiness "$origin/api/health" "$sha" ||
  fail 'Candidate did not pass loopback and revision-specific HTTPS readiness.'
if [[ -z $previous && $project != roznama ]]; then
  # Source fetch timers stay off until an operator runs the silent first load.
  timer enable --now "${timers[@]:0:2}" || fail 'Cannot activate staging timers.'
else
  restore_timers "${permitted[@]}" || fail 'Cannot resume release timers.'
fi
jq 'del(.timers,.previousGood)' "$attempt" | atomic_write "$good" || fail 'Cannot publish last good.'
rm -- "$attempt" && sync -- "$state" || fail 'Cannot clear the release attempt.'
printf 'Healthy release %s %s.\n' "$sha" "${candidate##*@}"
