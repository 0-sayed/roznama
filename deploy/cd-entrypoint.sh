#!/bin/bash -p
set -euo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
unset BASH_ENV ENV
[[ $# == 1 ]] || exit 2
case "$1" in
  staging) root=/opt/roznama-staging project=roznama_staging port=13210 ;;
  production) root=/opt/roznama project=roznama port=3200 ;;
  *) exit 2 ;;
esac
# Limit bytes and require EOF and exactly one newline. Bash read drops NUL bytes.
record=$(/usr/bin/timeout 10 /usr/bin/python3 -I -c '
import re
import sys
record = sys.stdin.buffer.read(124)
if not re.fullmatch(rb"[0-9a-f]{40} sha256:[0-9a-f]{64} (?:0|[1-9][0-9]{0,8})\n", record):
    raise SystemExit(2)
sys.stdout.buffer.write(record)
') || { printf '%s\n' 'Invalid release request.' >&2; exit 2; }
read -r sha digest sequence <<<"$record"
if [[ $1 == staging ]]; then
  [[ $sequence != 0 ]] || exit 2
  origin=https://roznama.bandai.sa
else
  [[ $sequence == 0 ]] || exit 2
  origin=''
fi
[[ $EUID == 0 ]] || { printf '%s\n' 'Release requires the installed sudo rule.' >&2; exit 2; }
for path in "$root" "$root/deploy" "$root/deploy/release.sh"; do
  if [[ -L $path ]] || ! read -r owner mode < <(/usr/bin/stat -c '%u %a' -- "$path" 2>/dev/null) ||
    [[ $owner != 0 ]] || (( (8#$mode & 0022) != 0 )); then
    printf '%s\n' 'Deployment root or release script is missing or unsafe.' >&2
    exit 2
  fi
done
exec /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin TZ=Asia/Riyadh HOME=/root \
  /bin/bash "$root/deploy/release.sh" apply "$root" "$project" "$port" "$origin" \
  "$sha" "ghcr.io/0-sayed/roznama@$digest" "$sequence"
