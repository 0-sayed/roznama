#!/usr/bin/env bash
set -euo pipefail
umask 077

root="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
project="${1:?Expected isolated Compose project}"
env_file="${2:?Expected fixture env file}"
[[ $project == roznama_t006_* && $POSTGRES_DB == roznama_t006_* ]]
scratch="$(mktemp -d)"
cleanup() {
  gpgconf --homedir "$scratch/private-key" --kill gpg-agent >/dev/null 2>&1 || true
  gpgconf --homedir "$scratch/public-key" --kill gpg-agent >/dev/null 2>&1 || true
  rm -r -- "$scratch"
}
trap cleanup EXIT

export TZ=Asia/Riyadh
export ROZNAMA_BACKUP_DIR="$scratch/dumps"
export BACKUP_DESTINATION=":local:$scratch/destination"
export BACKUP_GPG_HOME="$scratch/private-key" BACKUP_RCLONE_CONFIG="$scratch/rclone.conf"
export ROZNAMA_STATUS_DIR="${ROZNAMA_STATUS_DIR:?Expected mounted fixture status directory}"
mkdir "$ROZNAMA_BACKUP_DIR" "$scratch/destination" "$scratch/private-key" "$scratch/public-key"
touch "$BACKUP_RCLONE_CONFIG"

backup=(bash "$root/deploy/backup.sh" --project "$project" --env-file "$env_file")
restore=(bash "$root/deploy/restore.sh" --project "$project" --env-file "$env_file" --keyring "$scratch/private-key")
compose=(docker compose -p "$project" --env-file "$env_file" -f "$root/deploy/compose.yml")
psql=("${compose[@]}" exec -T postgres psql -XAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER")

gpg --batch --homedir "$scratch/private-key" --passphrase '' \
  --quick-generate-key 'Roznama Offline Fixture' default default 1d > "$scratch/gpg.log" 2>&1
BACKUP_GPG_RECIPIENT="$(
  gpg --batch --homedir "$scratch/private-key" --with-colons --list-keys 2>>"$scratch/gpg.log" |
  awk -F: '$1 == "fpr" && !found++ { print $10 }'
)"
export BACKUP_GPG_RECIPIENT
export BACKUP_GPG_SIGNER="$BACKUP_GPG_RECIPIENT"
gpg --batch --homedir "$scratch/private-key" --export "$BACKUP_GPG_RECIPIENT" |
  gpg --batch --homedir "$scratch/public-key" --import >>"$scratch/gpg.log" 2>&1

"${psql[@]}" -d "$POSTGRES_DB" -qc '
  create table if not exists t006_recovery_probe(value integer);
  delete from t006_recovery_probe;
  insert into t006_recovery_probe values (24601);
' > /dev/null
day="$(date +%F)"
latest_archive() {
  find "$ROZNAMA_BACKUP_DIR" -maxdepth 1 -type f -name 'roznama-*.dump.gpg' -printf '%f\n' | LC_ALL=C sort | tail -n 1
}
status="$ROZNAMA_STATUS_DIR/status.json"
mkdir "$scratch/bin"
cat >"$scratch/bin/rclone" <<'SH'
#!/bin/sh
touch "$RCLONE_CALLED"
exit 1
SH
chmod +x "$scratch/bin/rclone"
BACKUP_DESTINATION= BACKUP_RCLONE_CONFIG= RCLONE_CALLED="$scratch/rclone-called" \
  PATH="$scratch/bin:$PATH" "${backup[@]}" --local-only --snapshot
archive="$(latest_archive)"
[[ -s $ROZNAMA_BACKUP_DIR/$archive && -s $ROZNAMA_BACKUP_DIR/$archive.sig &&
   ! -e $scratch/rclone-called ]]
jq -e '.outcome == "succeeded"' "$status" >/dev/null
"${restore[@]}" --database roznama_restore_local --archive "$ROZNAMA_BACKUP_DIR/$archive"
[[ $("${psql[@]}" -d roznama_restore_local -qc 'select value from t006_recovery_probe') == 24601 ]]
(
  export BACKUP_DOCKER_PROBE="$scratch/backup-docker-probe"
  docker() { touch "$BACKUP_DOCKER_PROBE"; return 74; }
  export -f docker
  if BACKUP_RCLONE_CONFIG= "${backup[@]}" >"$scratch/incomplete-config" 2>&1; then
    printf '%s\n' 'An incomplete remote backup configuration unexpectedly passed.' >&2
    exit 1
  fi
  grep -Fxq 'Backup failed during copy.' "$scratch/incomplete-config"
  jq -e '.outcome == "failed" and .failure == "copy"' "$status" >/dev/null
  [[ ! -e $BACKUP_DOCKER_PROBE && $(latest_archive) == "$archive" ]]
)
printf '%s\n' 'Local backup, signed restore, and incomplete remote configuration passed.'
if [[ ${3:-} == --local-only ]]; then exit 0; fi
rm -- "$ROZNAMA_BACKUP_DIR/$archive" "$ROZNAMA_BACKUP_DIR/$archive.sig"

"${backup[@]}"
archive="$(latest_archive)"
cmp "$ROZNAMA_BACKUP_DIR/$archive" "$scratch/destination/$archive"
cmp "$ROZNAMA_BACKUP_DIR/$archive.sig" "$scratch/destination/$archive.sig"
jq -e '.outcome == "succeeded" and .lastSuccessAt != null' "$status" >/dev/null
prior_success="$(jq -er .lastSuccessAt "$status")"

recent="roznama-$(date -d "$day - 13 days" +%F).dump.gpg"
expired="roznama-$(date -d "$day - 14 days" +%F).dump.gpg"
for name in "$recent" "$expired"; do
  cp "$ROZNAMA_BACKUP_DIR/$archive" "$ROZNAMA_BACKUP_DIR/$name"
  cp "$ROZNAMA_BACKUP_DIR/$archive" "$scratch/destination/$name"
  cp "$ROZNAMA_BACKUP_DIR/$archive.sig" "$ROZNAMA_BACKUP_DIR/$name.sig"
  cp "$ROZNAMA_BACKUP_DIR/$archive.sig" "$scratch/destination/$name.sig"
done
touch "$scratch/destination/unrelated.dump.gpg"
failure=0
cp "$ROZNAMA_BACKUP_DIR/$archive" "$scratch/original.gpg"
corrupt_daily="$ROZNAMA_BACKUP_DIR/roznama-$day.dump.gpg"
printf '%s\n' 'invalid fixture ciphertext' >"$corrupt_daily"
cp "$corrupt_daily" "$scratch/destination/${corrupt_daily##*/}"
if BACKUP_GPG_HOME="$scratch/public-key" "${backup[@]}"; then
  printf '%s\n' 'Unverified same-day ciphertext unexpectedly passed.' >&2
  failure=1
elif ! jq -e --arg time "$prior_success" \
  '.outcome == "failed" and .failure == "verify" and .lastSuccessAt == $time' \
  "$status" >/dev/null; then
  printf '%s\n' 'Verification failure changed the last success or used the wrong status.' >&2
  failure=1
fi
if [[ ! -f "$ROZNAMA_BACKUP_DIR/$expired" || ! -f "$scratch/destination/$expired" ]]; then
  printf '%s\n' 'An unverified archive pruned the previous decryptable copy.' >&2
  failure=1
  cp "$scratch/original.gpg" "$ROZNAMA_BACKUP_DIR/$expired"
  cp "$scratch/original.gpg" "$scratch/destination/$expired"
fi
# Restore the fixture layout after intentionally corrupting the legacy path.
if [[ $corrupt_daily == "$ROZNAMA_BACKUP_DIR/$archive" ]]; then
  cp "$scratch/original.gpg" "$corrupt_daily"
  cp "$scratch/original.gpg" "$scratch/destination/$archive"
else
  rm -- "$corrupt_daily"
  rm -- "$scratch/destination/${corrupt_daily##*/}"
fi
prior_success="$(jq -er .lastSuccessAt "$status")"
(
  docker() {
    if [[ " $* " == *" pg_dump "* ]]; then
      printf '%s\n' 'Decryptable fixture with an invalid archive format.'
    else
      command docker "$@"
    fi
  }
  export -f docker
  if "${backup[@]}"; then exit 1; fi
  jq -e --arg time "$prior_success" \
    '.outcome == "failed" and .failure == "verify" and .lastSuccessAt == $time' \
    "$status" >/dev/null
)
[[ -f "$ROZNAMA_BACKUP_DIR/$expired" && -f "$scratch/destination/$expired" ]]
touch "$scratch/not-a-directory"
if BACKUP_DESTINATION=":local:$scratch/not-a-directory/blocked" "${backup[@]}"; then
  printf '%s\n' 'Copy to an invalid target unexpectedly succeeded.' >&2
  exit 1
fi
[[ -f "$ROZNAMA_BACKUP_DIR/$expired" && -f "$scratch/destination/$expired" ]]
jq -e --arg time "$prior_success" \
  '.outcome == "failed" and .failure == "copy" and .lastSuccessAt == $time' \
  "$status" >/dev/null
(
  flock -n 9
  "${backup[@]}"
  if "${backup[@]}" --snapshot; then
    printf '%s\n' 'A busy backup lock incorrectly authorized an upgrade.' >&2
    exit 1
  fi
) 9>"$ROZNAMA_BACKUP_DIR/.backup.lock"
[[ "$(jq -er .outcome "$status")" == failed ]]
future="roznama-$(date -d "$day + 1 day" +%F)T000000000000000-daily.dump.gpg"
printf '%s\n' 'newest unverified remote fixture' >"$scratch/destination/$future"
if "${backup[@]}"; then
  printf '%s\n' 'Retention accepted a newer unverified remote archive.' >&2
  exit 1
fi
jq -e --arg time "$prior_success" \
  '.outcome == "failed" and .failure == "retention" and .lastSuccessAt == $time' \
  "$status" >/dev/null
[[ -f "$ROZNAMA_BACKUP_DIR/$expired" && -f "$scratch/destination/$expired" ]]
rm -- "$scratch/destination/$future"
"${backup[@]}"
[[ -f "$scratch/destination/$recent" && -f "$ROZNAMA_BACKUP_DIR/$recent" ]]
[[ ! -e "$scratch/destination/$expired" && ! -e "$ROZNAMA_BACKUP_DIR/$expired" ]]
[[ ! -e "$scratch/destination/$expired.sig" && ! -e "$ROZNAMA_BACKUP_DIR/$expired.sig" ]]
[[ -s "$scratch/destination/$recent.sig" && -s "$ROZNAMA_BACKUP_DIR/$recent.sig" ]]
[[ -f "$scratch/destination/unrelated.dump.gpg" ]]
cmp "$ROZNAMA_BACKUP_DIR/$archive" "$scratch/destination/$archive"

path="$ROZNAMA_BACKUP_DIR/$archive"
if "${restore[@]}" --archive "$scratch/original.gpg" --database roznama_restore_unsigned; then
  printf '%s\n' 'Unsigned ciphertext unexpectedly passed restore.' >&2
  exit 1
fi
snapshot() {
  "${psql[@]}" -d "$1" -c \
    "select count(*) from pg_tables where schemaname in ('public', 'drizzle');
     select value from t006_recovery_probe;"
}
target=roznama_restore_fixture
if BACKUP_GPG_SIGNER="$(printf '%040d' 0)" "${restore[@]}" --archive "$path" --database "$target"; then
  printf '%s\n' 'A valid signature from the wrong signer passed restore.' >&2
  exit 1
fi
"${restore[@]}" --archive "$path" --database "$target"
[[ "$(snapshot "$target")" == "$(snapshot "$POSTGRES_DB")" ]]
if "${restore[@]}" --archive "$path" --database "$target"; then exit 1; fi
if "${restore[@]}" --archive "$path" --database "$POSTGRES_DB"; then exit 1; fi
head -c 64 "$path" > "$scratch/damaged.gpg"
cp "$path.sig" "$scratch/damaged.gpg.sig"
if "${restore[@]}" --archive "$scratch/damaged.gpg" --database roznama_restore_damaged; then exit 1; fi
[[ $("${psql[@]}" -d postgres -c "select count(*) from pg_database where datname = 'roznama_restore_damaged'") == 0 ]]
[[ $(snapshot "$POSTGRES_DB" | tail -1) == 24601 ]]

"${psql[@]}" -d "$POSTGRES_DB" -qc 'update t006_recovery_probe set value = 24602'
if "${backup[@]}" --snapshot; then
  fresh="$(latest_archive)"
  [[ $fresh != "$archive" && $fresh == *-pre-upgrade.dump.gpg ]]
  "${restore[@]}" --archive "$ROZNAMA_BACKUP_DIR/$fresh" --database roznama_restore_upgrade
  [[ $(snapshot roznama_restore_upgrade | tail -1) == 24602 ]]
else
  printf '%s\n' 'Fresh pre-upgrade snapshot failed.' >&2
  failure=1
fi

# Recovery changes only the URL; POSTGRES_DB retains its bootstrap value.
"${psql[@]}" -d "$target" -qc 'update t006_recovery_probe set value = 24603'
DATABASE_URL="${DATABASE_URL%/*}/$target" "${backup[@]}"
active="$(latest_archive)"
"${restore[@]}" --archive "$ROZNAMA_BACKUP_DIR/$active" --database roznama_restore_after_cutover
if [[ $(snapshot roznama_restore_after_cutover | tail -1) != 24603 ]]; then
  printf '%s\n' 'Backup missed the database selected by the cutover URL.' >&2
  failure=1
fi
[[ $(snapshot "$POSTGRES_DB" | tail -1) == 24602 ]]
(( failure == 0 ))
printf '%s\n' 'Encrypted transfer, overlap, retry, retention and separate restore passed.'
