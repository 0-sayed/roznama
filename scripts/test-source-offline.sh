#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "${BASH_SOURCE[0]%/*}/.." && pwd)
export NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--import=\"$root/scripts/block-test-network.mjs\""
if [[ ${1:-} == --db ]]; then
  node --env-file-if-exists=.env --import tsx "$root/scripts/source-test-db.ts"
  shift
fi

[[ ${1:-} == -- && $# -ge 2 ]]
shift
exec "$@"
