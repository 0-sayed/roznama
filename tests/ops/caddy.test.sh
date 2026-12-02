#!/usr/bin/env bash
set -euo pipefail
umask 077

root="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
scratch="$(mktemp -d)"
export XDG_DATA_HOME="$scratch/data" XDG_CONFIG_HOME="$scratch/config"
caddy_pid='' upstream_pid=''
cleanup() {
  if [[ -n $caddy_pid ]]; then kill "$caddy_pid" 2>/dev/null || true; wait "$caddy_pid" 2>/dev/null || true; fi
  if [[ -n $upstream_pid ]]; then kill "$upstream_pid" 2>/dev/null || true; wait "$upstream_pid" 2>/dev/null || true; fi
  rm -r -- "$scratch"
}
trap cleanup EXIT

upstream_port=16400
proxy_port=16443
{
  printf '{\n admin off\n auto_https disable_redirects\n skip_install_trust\n}\n'
  sed -e "s/__ROZNAMA_DOMAIN__/https:\/\/127.0.0.1:$proxy_port/" \
    -e "s/127.0.0.1:3200/127.0.0.1:$upstream_port/" \
    -e '/^https:.* {$/a\  bind 127.0.0.1\n  tls internal' "$root/deploy/Caddyfile.roznama"
} > "$scratch/Caddyfile"
caddy validate --config "$scratch/Caddyfile" --adapter caddyfile > "$scratch/validate.log" 2>&1

node --input-type=module - "$upstream_port" > "$scratch/upstream.log" 2>&1 <<'JS' &
import { createServer } from 'node:http';
createServer((request, response) => {
  const path = new URL(request.url, 'http://127.0.0.1').pathname;
  if (path === '/probe') response.end(request.headers['x-roznama-client-ip']);
  else response.writeHead(path.includes('missing') ? 404 : 204).end();
}).listen(Number(process.argv[2]), '127.0.0.1');
JS
upstream_pid=$!
caddy run --config "$scratch/Caddyfile" --adapter caddyfile > "$scratch/proxy.log" 2>&1 &
caddy_pid=$!

ca="$XDG_DATA_HOME/caddy/pki/authorities/local/root.crt"
origin="https://127.0.0.1:$proxy_port"
client=(curl --noproxy '*' --silent --show-error --max-time 3 --cacert "$ca")
for _ in {1..40}; do
  if [[ -f $ca ]] && "${client[@]}" -f "$origin/probe" >/dev/null 2>&1; then break; fi
  sleep 0.1
done

sentinel='t006-proxy-canary-secret'
ip="$("${client[@]}" -f -D "$scratch/headers" \
  -H 'X-Roznama-Client-IP: 203.0.113.10' -H "X-Roznama-Client-IP: $sentinel" \
  -H "Cookie: test=$sentinel" -H "Authorization: Bearer $sentinel" \
  -H "Referer: https://invalid.example.test/$sentinel" "$origin/probe?token=$sentinel")"
[[ $ip == 127.0.0.1 ]]
for header in \
  '^strict-transport-security: max-age=31536000' \
  '^x-content-type-options: nosniff' \
  '^x-frame-options: DENY' \
  '^referrer-policy: no-referrer'; do
  grep -qi "$header" "$scratch/headers"
done

access_count() { awk '/"logger":"http.log.access.roznama"/ { n++ } END { print n+0 }' "$scratch/proxy.log"; }
count="$(access_count)"
(( count >= 1 ))
for path in "/cal/$sentinel.ics" "/%63al/$sentinel.ics" "/api/settings/feed?token=$sentinel"; do
  [[ $("${client[@]}" -o /dev/null -w '%{http_code}' "$origin$path") == 204 ]]
done
[[ $("${client[@]}" -o /dev/null -w '%{http_code}' "$origin/cal/missing-$sentinel.ics") == 404 ]]
[[ $(access_count) == "$count" ]]
kill "$upstream_pid"
wait "$upstream_pid" 2>/dev/null || true
upstream_pid=''
[[ $("${client[@]}" -o /dev/null -w '%{http_code}' "$origin/cal/$sentinel.ics") == 502 ]]
[[ $(access_count) == "$count" ]]
if grep -qiF "$sentinel" "$scratch/proxy.log" "$scratch/upstream.log"; then
  printf '%s\n' 'Credential canary reached a log.' >&2
  exit 1
fi
printf '%s\n' 'Caddy TLS, peer-IP overwrite, security headers and feed log isolation passed.'
