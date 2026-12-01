#!/usr/bin/env bash
set -euo pipefail
bridge=
if [[ ${1:-} == --db ]]; then
  test_port=$(node --env-file-if-exists=.env --import tsx scripts/source-test-port.ts)
  relay_dir=$(mktemp -d /tmp/roznama-t002-net.XXXXXXXX)
  bridge=$relay_dir/db.sock
  socat "UNIX-LISTEN:$bridge,mode=0600,fork,unlink-close" "TCP4:127.0.0.1:$test_port" &
  relay=$!
  trap 'kill "$relay" 2>/dev/null || true; wait "$relay" 2>/dev/null || true; rmdir "$relay_dir"' EXIT
  for _ in {1..100}; do
    [[ -S $bridge ]] && break
    sleep 0.02
  done
  [[ -S $bridge ]]
  shift
fi

[[ ${1:-} == -- ]]
shift
unshare --user --map-root-user --net bash -euo pipefail -c '
  bridge=$1
  port=$2
  shift 2
  ip link set lo up
  [[ $(ip -o link show | wc -l) == 1 ]]
  [[ -z $(ip -4 route show default) && -z $(ip -6 route show default) ]]
  if [[ -n $bridge ]]; then
    socat "TCP4-LISTEN:$port,bind=127.0.0.1,fork" "UNIX-CONNECT:$bridge" &
    server=$!
    trap '\''kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true'\'' EXIT
    for _ in {1..100}; do
      [[ $(ss -H -ltn "sport = :$port") ]] && break
      sleep 0.02
    done
    [[ $(ss -H -ltn "sport = :$port") ]]
  fi
  "$@"
' offline "$bridge" "${test_port:-}" "$@"
