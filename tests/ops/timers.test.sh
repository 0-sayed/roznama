#!/usr/bin/env bash
set -euo pipefail

root="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
units="$root/deploy/systemd"
systemd-analyze verify "$units"/*.service "$units"/*.timer

TZ=Europe/Berlin python3 - "$units" <<'PY'
from datetime import datetime, timedelta
from pathlib import Path
import re
import subprocess
import sys

units = Path(sys.argv[1])
expressions = {
    'fetch': '*-*-* 07,17:30:00 Asia/Riyadh',
    'dispatch': '*-*-* *:00/15:00 Asia/Riyadh',
    'manual-fetch': '*-*-* *:*:00 Asia/Riyadh',
    'backup': '*-*-* 02:15:00 Asia/Riyadh',
}

def samples(expression, base):
    result = subprocess.check_output([
        'systemd-analyze', 'calendar', '--base-time=' + base,
        '--iterations=4', expression,
    ], text=True)
    local = re.findall(r'(?:Next elapse:|Iter\. #\d+:) \w+ ([\d-]+ [\d:]+ \w+)', result)
    utc = re.findall(r'\(in UTC\): \w+ ([\d-]+ [\d:]+) UTC', result)
    assert len(local) == len(utc) == 4
    return local, [datetime.fromisoformat(value) for value in utc]

for name, expression in expressions.items():
    timer = (units / f'roznama-{name}.timer').read_text().splitlines()
    service = (units / f'roznama-{name}.service').read_text().splitlines()
    assert f'OnCalendar={expression}' in timer
    assert f'Unit=roznama-{name}.service' in timer
    assert 'Persistent=' + ('false' if name == 'manual-fetch' else 'true') in timer
    assert 'AccuracySec=1s' in timer and 'Type=oneshot' in service
    assert all('Restart=' not in line for line in service)
    command = next(line for line in service if line.startswith('ExecStart='))
    assert command.endswith({
        'fetch': 'fetch --live',
        'manual-fetch': 'fetch --live --claim-only',
        'dispatch': '--no-deps dispatch',
        'backup': '/opt/roznama/deploy/backup.sh',
    }[name])

spring, _ = samples(expressions['fetch'], '2026-03-28 00:00:00')
fall, _ = samples(expressions['fetch'], '2026-10-24 00:00:00')
assert [line.split(' ', 1)[1] for line in spring] == [
    '05:30:00 CET', '15:30:00 CET', '06:30:00 CEST', '16:30:00 CEST'
]
assert [line.split(' ', 1)[1] for line in fall] == [
    '06:30:00 CEST', '16:30:00 CEST', '05:30:00 CET', '15:30:00 CET'
]
for day in ['2026-03-29', '2026-10-25']:
    for name, minutes in [('dispatch', 15), ('manual-fetch', 1), ('backup', 1440)]:
        base = day + (' 00:57:30 UTC' if name == 'manual-fetch' else ' 00:35:00 UTC')
        _, times = samples(expressions[name], base)
        assert all(after - before == timedelta(minutes=minutes) for before, after in zip(times, times[1:]))
        if name == 'backup':
            assert all(time.strftime('%H:%M') == '23:15' for time in times)
print('Four systemd timers passed verification and Riyadh DST schedule checks.')
PY

staging="$(mktemp -d)"
trap 'rm -rf -- "$staging"' EXIT
source "$root/deploy/bootstrap-staging.sh"
render_units "$root/deploy" "$staging" /opt/roznama-staging
systemd-analyze verify "$staging"/*.service "$staging"/*.timer
for job in dispatch backup fetch manual-fetch; do
  diff -u <(grep -E '^(OnCalendar|AccuracySec|Persistent)=' "$units/roznama-$job.timer") \
    <(grep -E '^(OnCalendar|AccuracySec|Persistent)=' "$staging/roznama-staging-$job.timer")
  grep -qx "Unit=roznama-staging-$job.service" "$staging/roznama-staging-$job.timer"
  grep -q "/opt/roznama-staging/deploy/release.sh job /opt/roznama-staging roznama_staging $job$" \
    "$staging/roznama-staging-$job.service"
done
[[ $(find "$staging" -type f | wc -l) == 8 ]]
printf '%s\n' 'Four generated staging timer pairs passed systemd validation.'
