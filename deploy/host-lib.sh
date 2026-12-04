#!/usr/bin/env bash

fail() {
  printf '%s\n' "$*" >&2
  exit 1
}

owned_path() {
  local kind=$1 path=$2 owner mode
  [[ ! -L $path && ( ( $kind == file && -f $path ) || ( $kind == dir && -d $path ) ) ]] || return 1
  read -r owner mode < <(stat -c '%u %a' -- "$path") || return 1
  [[ $owner == "$EUID" ]] && (( (8#$mode & 0022) == 0 ))
}

private_file() {
  owned_path file "$1" && [[ $(stat -c '%a' -- "$1") == 600 ]]
}

atomic_write() {
  local destination=$1 temporary
  temporary=$(mktemp "${destination%/*}/.roznama-XXXXXX") || return 1
  if ! cat >"$temporary" || ! sync -- "$temporary" || ! mv -fT -- "$temporary" "$destination"; then
    rm -f -- "$temporary"
    return 1
  fi
  sync -- "${destination%/*}"
}

# Never follow an untrusted path under the shared, sticky lock directory.
open_lock() {
  local path=$1 candidate
  if [[ ! -e $path && ! -L $path ]]; then
    candidate=$(mktemp "${path%/*}/.roznama-lock-XXXXXX") || return 1
    ln -T -- "$candidate" "$path" 2>/dev/null || true
    rm -f -- "$candidate"
  fi
  private_file "$path" || return 1
  exec 9<>"$path"
  flock -w 900 -x 9
}

docker_local() {
  # Keep the lock in the controller. A surviving Docker client must not hold it.
  timeout --kill-after=10s "${ROZNAMA_DOCKER_TIMEOUT:-240s}" docker --context default "$@" 9>&-
}

owns_loopback_port() {
  local port=$1 container=$2 listeners
  listeners=$(ss -H -ltn "sport = :$port") || return 1
  [[ -n $listeners ]] || return 0
  [[ -n $container ]] || return 1
  # Reject wildcard, IPv6, and extra listeners even if the project owns its binding.
  awk -v endpoint="127.0.0.1:$port" 'NR != 1 || $4 != endpoint {exit 1}' <<<"$listeners" || return 1
  docker_local container inspect "$container" 2>/dev/null |
    jq -e --arg port "$port" '.[0] | .State.Running and
      .NetworkSettings.Ports["3000/tcp"] == [{HostIp:"127.0.0.1",HostPort:$port}]' >/dev/null 2>&1
}
