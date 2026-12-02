#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
export TZ=Asia/Riyadh

project=roznama
env_file=/opt/roznama/.env
target='' archive='' keyring=''
while (( $# )); do
  case "$1" in
    --project) project="${2:?Missing project}" ;;
    --env-file) env_file="${2:?Missing environment file}" ;;
    --database) target="${2:?Missing database}" ;;
    --archive) archive="${2:?Missing archive}" ;;
    --keyring) keyring="${2:?Missing keyring}" ;;
    *) printf '%s\n' 'Invalid restore argument.' >&2; exit 2 ;;
  esac
  shift 2
done

if [[ ! $target =~ ^roznama_restore_[a-z0-9_]{1,47}$ ||
  ! ${POSTGRES_USER:-} =~ ^[a-zA-Z_][a-zA-Z0-9_]{0,62}$ ||
  ! ${BACKUP_GPG_SIGNER:-} =~ ^([[:xdigit:]]{40}|[[:xdigit:]]{64})$ ||
  ! -f $env_file || ! -s $archive || ! -s $archive.sig || ! -d $keyring ]]; then
  printf '%s\n' 'Restore requires an encrypted archive, an operator keyring and a new restore database.' >&2
  exit 2
fi

dir="$(cd -- "$(dirname -- "$0")" && pwd)"
# shellcheck source=deploy/active-database.sh
source "$dir/active-database.sh"
compose=(docker compose -p "$project" --env-file "$env_file" -f "$dir/compose.yml")
if ! database="$(read_active_database "${compose[@]}")" || [[ $target == "$database" ]]; then
  printf '%s\n' 'Restore requires a target separate from the active database.' >&2
  exit 2
fi
created=false
scratch=''
cleanup() {
  if [[ -n $scratch ]]; then rm -r -- "$scratch"; fi
  if "$created"; then
    if ! "${compose[@]}" exec -T postgres dropdb --maintenance-db=postgres -U "$POSTGRES_USER" \
      --no-password "$target" >/dev/null 2>&1; then
      printf '%s\n' 'Could not remove the failed scratch restore.' >&2
    fi
  fi
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

# Verify a private ciphertext copy and restore only those verified bytes.
scratch="$(mktemp -d)"
bytes="$(stat -Lc '%s' -- "$archive")"
signature_bytes="$(stat -Lc '%s' -- "$archive.sig")"
if ! (( signature_bytes <= 65536 )) ||
  ! df -Pk -- "$scratch" | awk -v required="$(( (bytes + signature_bytes + 1023) / 1024 + 1048576 ))" \
    'NR > 1 && $4 < required { low=1 } END { exit low }'; then
  printf '%s\n' 'Restore needs space for the encrypted archive and a valid signature file.' >&2
  exit 1
fi
cp -- "$archive" "$scratch/archive.gpg"
cp -- "$archive.sig" "$scratch/archive.gpg.sig"
if ! gpg --batch --no-tty --no-auto-key-retrieve --homedir "$keyring" --status-fd 1 \
  --verify "$scratch/archive.gpg.sig" "$scratch/archive.gpg" 2>/dev/null |
  awk -v pinned="${BACKUP_GPG_SIGNER^^}" '$1 == "[GNUPG:]" && $2 == "VALIDSIG" && $3 == pinned { valid=1 } END { exit !valid }'; then
  printf '%s\n' 'Backup signature failed verification.' >&2
  exit 1
fi

if ! "${compose[@]}" exec -T postgres createdb --maintenance-db=postgres -U "$POSTGRES_USER" \
  --no-password "$target" >/dev/null 2>&1; then
  printf '%s\n' 'Could not create the requested scratch database.' >&2
  exit 1
fi
created=true
if ! gpg --batch --no-tty --homedir "$keyring" --decrypt -- "$scratch/archive.gpg" 2>/dev/null |
  "${compose[@]}" exec -T postgres pg_restore --exit-on-error --single-transaction \
    --no-owner --no-privileges --no-password -U "$POSTGRES_USER" -d "$target" >/dev/null 2>&1; then
  printf '%s\n' 'Encrypted restore failed.' >&2
  exit 1
fi
created=false
printf '%s\n' 'Restore completed in a separate database.'
