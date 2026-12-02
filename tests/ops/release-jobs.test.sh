#!/usr/bin/env bash
set -euo pipefail

root="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
project="${1:?Expected isolated Compose project}"
env_file="${2:?Expected fixture env file}"
[[ $project == roznama_t006_rehearsal && $POSTGRES_DB == roznama_t006_rehearsal ]]
[[ -z ${SMTP_HOST:-}${VAPID_PRIVATE_KEY:-} ]]
compose=(docker compose -p "$project" --env-file "$env_file" -f "$root/deploy/compose.yml")
db=roznama_t006_ledger_fixture
url="${DATABASE_URL%/*}/$db"
export SOURCE_USER_AGENT='Roznama offline gate fixture (test@example.test)'
"${compose[@]}" exec -T postgres createdb -U "$POSTGRES_USER" "$db"
DATABASE_URL="$url" "${compose[@]}" run --rm -T --no-deps migrate

run_jobs() {
  local expected="$1" job
  for job in dispatch fetch; do
    local args=()
    if [[ $job == fetch ]]; then args=(--live --claim-only); fi
    local rc=0 output
    output="$(DATABASE_URL="$url" "${compose[@]}" run --rm -T --no-deps \
      "$job" "${args[@]}" 2>/dev/null)" || rc=$?
    if [[ $expected == ready ]]; then
      if [[ $rc != 0 ]]; then
        printf 'Job %s rejected the verified fixture schema (exit %s).\n' "$job" "$rc" >&2
        return 1
      fi
      jq -es 'any(.[]; .event == "job.finished" and .database == "ready")' <<< "$output" >/dev/null
    else
      if [[ $rc != 1 ]]; then
        printf 'Job %s accepted a stale migration ledger.\n' "$job" >&2
        return 1
      fi
      jq -es 'any(.[]; .event == "job.failed" and .database == "unready")' <<< "$output" >/dev/null
    fi
  done
}

run_jobs ready
"${compose[@]}" exec -T postgres psql -Xq -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$db" \
  -c "update drizzle.__drizzle_migrations set hash = 'stale_fixture' where id = (select max(id) from drizzle.__drizzle_migrations)"
run_jobs unready
printf '%s\n' 'Packaged fetch and dispatch rejected the stale migration ledger before job work.'
