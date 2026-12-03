#!/usr/bin/env bash
set -euo pipefail

root="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
file="$root/deploy/compose.yml"

case "${1:-config}" in
  config)
    env \
      ROZNAMA_IMAGE=roznama:fixture ROZNAMA_BIND_PORT=13200 \
      ROZNAMA_STATUS_DIR=/tmp/roznama-fixture-status \
      ROZNAMA_BACKUP_MODE=local ROZNAMA_BACKUP_DIR=/tmp/roznama-fixture-backups \
      APP_ORIGIN=https://127.0.0.1:13443 BETTER_AUTH_URL=https://127.0.0.1:13443 \
      POSTGRES_DB=roznama_t006_rehearsal POSTGRES_USER=fixture POSTGRES_PASSWORD=fixture \
      DATABASE_URL=postgresql://fixture:fixture@postgres/roznama_t006_rehearsal \
      docker compose --env-file /dev/null -f "$file" -p roznama_t006_config --profile ops --profile host-config config --format json |
      jq -e '
        .services as $s |
        ([ $s.web.image, $s.fetch.image, $s.dispatch.image, $s.migrate.image ] | unique) == ["roznama:fixture"] and
        ([ $s.web, $s.fetch, $s.dispatch, $s.migrate, $s.postgres ] | all(.pull_policy == "never" and .environment.TZ == "Asia/Riyadh")) and
        $s.postgres.image == "postgres:17-alpine" and
        ([$s[] | .ports[]?] | length) == 1 and
        $s.web.ports[0].host_ip == "127.0.0.1" and
        $s.web.ports[0].published == "13200" and
        $s.web.depends_on.migrate.condition == "service_completed_successfully" and
        $s.fetch.depends_on.migrate.condition == "service_completed_successfully" and
        $s.dispatch.depends_on.migrate.condition == "service_completed_successfully" and
        $s.web.depends_on.postgres.condition == "service_healthy" and
        $s.migrate.depends_on.postgres.condition == "service_healthy" and
        $s.web.volumes[0].read_only and
        $s.web.volumes[0].target == "/run/roznama/backup" and
        $s.fetch.entrypoint == ["node", "/app/jobs/fetch.cjs"] and
        $s.dispatch.entrypoint == ["node", "/app/jobs/dispatch.cjs"] and
        ($s.fetch.profiles == ["ops"] and $s.dispatch.profiles == ["ops"]) and
        $s["backup-config"].profiles == ["host-config"] and
        $s["backup-config"].environment.ROZNAMA_BACKUP_MODE == "local" and
        $s["backup-config"].environment.ROZNAMA_BACKUP_DIR == "/tmp/roznama-fixture-backups"
      ' >/dev/null
    printf '%s\n' 'Compose service, network, port and migration contracts passed.'
    ;;
  *)
    printf '%s\n' 'Expected config.' >&2
    exit 2
    ;;
esac
