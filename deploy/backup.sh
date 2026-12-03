#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
export TZ=Asia/Riyadh

project=roznama
env_file=/opt/roznama/.env
archive_kind=daily
local_only=false
while (( $# )); do
  case "$1" in
    --project) project="${2:?Missing project}"; shift 2 ;;
    --env-file) env_file="${2:?Missing environment file}"; shift 2 ;;
    --snapshot) archive_kind=pre-upgrade; shift ;;
    --local-only) local_only=true; shift ;;
    *) printf '%s\n' 'Invalid backup argument.' >&2; exit 2 ;;
  esac
done

if [[ ! ${POSTGRES_USER:-} =~ ^[a-zA-Z_][a-zA-Z0-9_]{0,62}$ ||
  ! -f $env_file || ! -d ${ROZNAMA_BACKUP_DIR:-} || ! -d ${ROZNAMA_STATUS_DIR:-} ]]; then
  printf '%s\n' 'Invalid backup configuration.' >&2
  exit 2
fi

exec 9>"$ROZNAMA_BACKUP_DIR/.backup.lock"
if ! flock -n 9; then
  printf '%s\n' 'Backup already running.'
  if [[ $archive_kind == pre-upgrade ]]; then exit 1; fi
  exit 0
fi

dir="$(cd -- "$(dirname -- "$0")" && pwd)"
# shellcheck source=deploy/active-database.sh
source "$dir/active-database.sh"
compose=(docker compose -p "$project" --env-file "$env_file" -f "$dir/compose.yml")
status="$ROZNAMA_STATUS_DIR/status.json"
attempt="$(date -u +%Y-%m-%dT%H:%M:%S.%3NZ)"
last_success=null
if [[ -f $status ]]; then
  last_success="$(jq -cer --arg now "$attempt" '
    .lastSuccessAt | select(type == "string") |
    select(test("^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{3}Z$") and . <= $now)
  ' "$status" 2>/dev/null | jq -Rc .)" || last_success=null
  [[ -n $last_success ]] || last_success=null
fi
failure=dump
archive_temp=''
signature_temp=''
status_temp=''
write_status() {
  local outcome="$1" code="$2"
  status_temp="$(mktemp "$ROZNAMA_STATUS_DIR/.status-XXXXXX")" || return
  jq -n --arg attempt "$attempt" --argjson success "$last_success" --arg outcome "$outcome" \
    --argjson failure "$code" \
    '{version:1,lastAttemptAt:$attempt,lastSuccessAt:$success,outcome:$outcome,failure:$failure}' \
    >"$status_temp" || return
  chmod 0640 "$status_temp" || return
  mv -f -- "$status_temp" "$status" || return
  status_temp=''
}
finish() {
  local result=$?
  trap - EXIT
  if [[ -n $archive_temp ]]; then rm -f -- "$archive_temp"; fi
  if [[ -n $signature_temp ]]; then rm -f -- "$signature_temp"; fi
  if [[ -n $status_temp ]]; then rm -f -- "$status_temp"; fi
  if (( result != 0 )); then
    write_status failed "\"$failure\"" || true
    if [[ -n $status_temp ]]; then rm -f -- "$status_temp"; fi
    printf 'Backup failed during %s.\n' "$failure" >&2
  fi
  exit "$result"
}
trap finish EXIT
trap 'exit 1' HUP INT TERM

df -Pk -- / "$ROZNAMA_BACKUP_DIR" | awk 'NR > 1 && $4 < 1048576 { low=1 } END { exit low }'
failure=copy
destination="${BACKUP_DESTINATION:-}"
destination="${destination%/}"
if ! "$local_only"; then
  [[ $destination == *:* && -n ${destination##*:} && $destination != *$'\n'* &&
     -f ${BACKUP_RCLONE_CONFIG:-} ]]
fi
failure=dump
database="$(read_active_database "${compose[@]}")"
failure=encrypt
[[ -d ${BACKUP_GPG_HOME:-} && ${BACKUP_GPG_RECIPIENT:-} =~ ^([[:xdigit:]]{40}|[[:xdigit:]]{64})$ ]]

stamp="$(date +%Y-%m-%dT%H%M%S%N)"
day="${stamp%%T*}"
cutoff="$(date -d "$day - 13 days" +%F)"
name="roznama-$stamp-$archive_kind.dump.gpg"
archive="$ROZNAMA_BACKUP_DIR/$name"
failure=dump
[[ ! -e $archive ]]
archive_temp="$(mktemp "$ROZNAMA_BACKUP_DIR/.dump-XXXXXX")"
if "${compose[@]}" exec -T postgres pg_dump --no-password \
  -U "$POSTGRES_USER" -d "$database" -Fc 2>/dev/null |
  gpg --batch --no-tty --homedir "$BACKUP_GPG_HOME" --trust-model always \
    --recipient "$BACKUP_GPG_RECIPIENT" --encrypt --output - >"$archive_temp" 2>/dev/null; then
  [[ -s $archive_temp ]]
else
  result=("${PIPESTATUS[@]}")
  if (( result[1] != 0 )); then failure=encrypt; fi
  exit 1
fi

failure=verify
[[ ${BACKUP_GPG_SIGNER:-} =~ ^([[:xdigit:]]{40}|[[:xdigit:]]{64})$ ]]
# Consume the full plaintext stream, including data past the archive listing,
# so that GnuPG verifies the ciphertext through the end before anything prunes.
gpg --batch --no-tty --pinentry-mode error --homedir "$BACKUP_GPG_HOME" \
  --decrypt -- "$archive_temp" 2>/dev/null |
  "${compose[@]}" exec -T postgres sh -c \
    'pg_restore --list >/dev/null; result=$?; cat >/dev/null || exit; exit "$result"' \
    2>/dev/null
signature_temp="$(mktemp "$ROZNAMA_BACKUP_DIR/.sig-XXXXXX")"
gpg --batch --no-tty --pinentry-mode error --homedir "$BACKUP_GPG_HOME" \
  --local-user "${BACKUP_GPG_SIGNER}!" --detach-sign --output - -- "$archive_temp" >"$signature_temp" 2>/dev/null
[[ -s $signature_temp ]]
# Publish the archive last so a local restore discovers a complete pair.
mv -- "$signature_temp" "$archive.sig"
signature_temp=''
mv -- "$archive_temp" "$archive"
archive_temp=''

archive_stamp() {
  [[ $1 =~ ^roznama-([0-9]{4}-[0-9]{2}-[0-9]{2})((T[0-9]{15})-(daily|pre-upgrade))?\.dump\.gpg(\.sig)?$ ]] || return 1
  local value="${BASH_REMATCH[1]}" time="${BASH_REMATCH[3]}" normalized
  normalized="$(date -d "$value" +%F 2>/dev/null)" || return 1
  [[ $normalized == "$value" ]] || return 1
  printf '%s%s\n' "$value" "$time"
}

if ! "$local_only"; then
  failure=copy
  remote=(rclone --config "$BACKUP_RCLONE_CONFIG" --ask-password=false --retries 1 --low-level-retries 1)
  for file in "$archive.sig" "$archive"; do
    object="$destination/${file##*/}"
    "${remote[@]}" copyto --immutable "$file" "$object" >/dev/null 2>&1
    remote_hash="$("${remote[@]}" cat "$object" 2>/dev/null | sha256sum)"
    local_hash="$(sha256sum -- "$file")"
    [[ ${remote_hash%% *} == "${local_hash%% *}" ]]
  done
fi

failure=retention
shopt -s nullglob
local_expired=()
remote_expired=()
for file in "$ROZNAMA_BACKUP_DIR"/roznama-*.dump.gpg "$ROZNAMA_BACKUP_DIR"/roznama-*.dump.gpg.sig; do
  if ! stored="$(archive_stamp "${file##*/}")"; then continue; fi
  if [[ $stored > $stamp ]]; then exit 1; fi
  if [[ ${stored%%T*} < $cutoff ]]; then
    local_expired+=("$file")
  fi
done
if ! "$local_only"; then
  listing="$("${remote[@]}" lsf --files-only "$destination" 2>/dev/null)"
  while IFS= read -r remote_name; do
    if ! stored="$(archive_stamp "$remote_name")"; then continue; fi
    if [[ $stored > $stamp ]]; then exit 1; fi
    if [[ ${stored%%T*} < $cutoff ]]; then
      remote_expired+=("$remote_name")
    fi
  done <<< "$listing"
  for remote_name in "${remote_expired[@]}"; do
    "${remote[@]}" deletefile "$destination/$remote_name" >/dev/null 2>&1
  done
fi
for file in "${local_expired[@]}"; do rm -- "$file"; done

last_success="\"$(date -u +%Y-%m-%dT%H:%M:%S.%3NZ)\""
write_status succeeded null
printf 'Verified encrypted backup: %s\n' "$name"
