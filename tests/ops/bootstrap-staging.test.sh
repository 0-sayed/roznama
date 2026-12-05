#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
repo="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
bootstrap="$repo/deploy/bootstrap-staging.sh"
[[ -f $bootstrap ]] || { echo 'Missing T009 staging bootstrap.' >&2; exit 1; }
source "$bootstrap"

scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
root="$scratch/root"
mkdir -p "$root/state" "$root/status"
env_file="$root/staging.fixture"
admin_email=verified@example.test
fingerprint=1111111111111111111111111111111111111111
fixed_public=$(printf '%064d' 0 | (printf '\004'; cat) | base64 -w0 | tr '+/' '-_' | tr -d '=')
fixed_private=$(printf '%032d' 0 | base64 -w0 | tr '+/' '-_' | tr -d '=')
generated_vapid=$(docker_local() {
  [[ " $* " == *' --log-driver none '* && " $* " == *' --network none '* ]] || return 1
  printf 'fixture-pair\n'
}; vapid_material)
[[ $generated_vapid == fixture-pair ]]
export MOCK_TRACE="$scratch/trace"
touch "$MOCK_TRACE"
prefix="$scratch/prefix"
printf '%s\n' 'SMTP_HOST=smtp.example.test' 'SMTP_PORT=465' "SMTP_USER='fixture mail'" \
  "SMTP_PASSWORD='fixture canary # \$literal" \
  'APP_ORIGIN=https://not-an-assignment.example.test' "last line'" >"$prefix"
printf '%s' 'SMTP_FROM="Fixture <mail@example.test>"' >>"$prefix"
cp "$prefix" "$env_file"
snapshot() { cp -- "$env_file" "$scratch/before"; }
preserved() { cmp "$scratch/before" "$env_file"; }
reject() {
  local expected=$1
  shift
  if ( "$@" ) >"$scratch/rejected" 2>&1; then
    printf 'Expected rejection: %s\n' "$1" >&2
    return 1
  fi
  if grep -Eq 'fixture canary|123456-fixture|google-fixture-secret' "$scratch/rejected"; then
    printf '%s\n' 'Bootstrap printed fixture credentials.' >&2
    return 1
  fi
  if [[ -n $expected ]] && ! grep -Fxq -- "$expected" "$scratch/rejected"; then
    printf 'Missing expected rejection: %s\n' "$expected" >&2
    return 1
  fi
}
vapid_material() { printf '%s %s\n' "$fixed_public" "$fixed_private"; }
check_vapid() { [[ $1 == "$fixed_public" && $2 == "$fixed_private" ]]; }

snapshot
reject 'Cannot read staging configuration.' write_environment '' "$fingerprint"
preserved
chmod 640 "$env_file"
reject 'Staging requires a root-owned mode-0600 environment file.' write_environment "$admin_email" "$fingerprint"
preserved
chmod 600 "$env_file"
write_environment "$admin_email" "$fingerprint" >"$scratch/result" 2>&1
cmp -n "$(wc -c <"$prefix")" "$prefix" "$env_file"
[[ $(stat -c '%a' "$env_file") == 600 ]]
if grep -q 'fixture canary' "$scratch/result"; then
  printf '%s\n' 'Bootstrap printed fixture SMTP material.' >&2
  exit 1
fi
snapshot
write_environment "$admin_email" "$fingerprint"
preserved

# Preserve optional Google credentials exactly and keep them out of output.
for google_client_id in 123456-fixture.apps.googleusercontent.com 123456.apps.googleusercontent.com; do
  cp "$prefix" "$env_file"
  printf '\nGOOGLE_CLIENT_ID=%s\nGOOGLE_CLIENT_SECRET="google-fixture-secret"\n' "$google_client_id" >>"$env_file"
  cp "$env_file" "$scratch/google"
  if ! write_environment "$admin_email" "$fingerprint" >"$scratch/result" 2>&1; then
    printf '%s\n' 'Bootstrap rejected valid optional Google credentials.' >&2
    exit 1
  fi
  cmp -n "$(wc -c <"$scratch/google")" "$scratch/google" "$env_file"
  snapshot
  write_environment "$admin_email" "$fingerprint" >>"$scratch/result" 2>&1
  preserved
  if grep -Eq '123456|google-fixture-secret' "$scratch/result"; then
    printf '%s\n' 'Bootstrap printed fixture Google credentials.' >&2
    exit 1
  fi
done

for invalid_google in \
  'GOOGLE_CLIENT_ID=123456-fixture.apps.googleusercontent.com' \
  'GOOGLE_CLIENT_SECRET=google-fixture-secret' \
  $'GOOGLE_CLIENT_ID=invalid.apps.googleusercontent.com\nGOOGLE_CLIENT_SECRET=google-fixture-secret' \
  $'GOOGLE_CLIENT_ID=123456-.apps.googleusercontent.com\nGOOGLE_CLIENT_SECRET=google-fixture-secret' \
  $'GOOGLE_CLIENT_ID=123456-fixture.apps.googleusercontent.com\nGOOGLE_CLIENT_SECRET="google-fixture-secret bad"'; do
  cp "$prefix" "$env_file"
  printf '\n%s\n' "$invalid_google" >>"$env_file"
  snapshot
  reject 'Cannot read staging configuration.' write_environment "$admin_email" "$fingerprint"
  preserved
done

cp "$prefix" "$env_file"
printf '\nGOOGLE_CLIENT_ID=\nGOOGLE_CLIENT_SECRET=\n' >>"$env_file"
write_environment "$admin_email" "$fingerprint"
snapshot
write_environment "$admin_email" "$fingerprint"
preserved
printf "UNAPPROVED='unclosed\n" >>"$env_file"
snapshot
reject 'Compose cannot read staging configuration.' write_environment "$admin_email" "$fingerprint"
preserved
sed -i '/^UNAPPROVED=/d; /^VAPID_PRIVATE_KEY=/d' "$env_file"
snapshot
reject 'Cannot read staging configuration.' write_environment "$admin_email" "$fingerprint"
preserved
cp "$prefix" "$env_file"
printf '\nAPP_ORIGIN=https://unapproved.example.test\n' >>"$env_file"
snapshot
reject 'Cannot read staging configuration.' write_environment "$admin_email" "$fingerprint"
preserved

# Operator-approved source settings and restored database targets survive reruns.
cp "$prefix" "$env_file"
write_environment "$admin_email" "$fingerprint"
sed -i 's/^SOURCE_USER_AGENT=$/SOURCE_USER_AGENT=Roznama-Fixture/; s|@postgres/roznama_staging$|@postgres:5432/roznama_restore_recovery|' "$env_file"
snapshot
write_environment "$admin_email" "$fingerprint"
preserved
sed -i 's|@postgres:5432/|@postgres:6543/|' "$env_file"
snapshot
reject 'Cannot read staging configuration.' write_environment "$admin_email" "$fingerprint"
preserved

# Rerunning the renderer replaces old local unit text and keeps every job.
mkdir "$scratch/units"
printf 'Old fetch unit\n' >"$scratch/units/roznama-staging-fetch.service"
for _ in 1 2; do
  render_units "$bootstrap_dir" "$scratch/units" "$root"
  for job in dispatch backup fetch manual-fetch; do
    grep -Fxq "Unit=roznama-staging-$job.service" "$scratch/units/roznama-staging-$job.timer"
    grep -qF "$root/deploy/release.sh job $root roznama_staging $job" "$scratch/units/roznama-staging-$job.service"
  done
  [[ $(find "$scratch/units" -type f | wc -l) == 8 ]]
done

# A failed install leaves the previous tool set intact.
(
  install() {
    local -a args=()
    while (($#)); do
      case "$1" in -o|-g) shift 2 ;; *) args+=("$1"); shift ;; esac
    done
    if [[ -e $scratch/reject-tools && ${args[*]} == */host-lib.sh* ]]; then return 1; fi
    command install "${args[@]}"
  }
  install_release_tools "$bootstrap_dir" "$root"
  cp -a "$root/deploy" "$scratch/old-tools"
  cp -a "$bootstrap_dir" "$scratch/new-tools"
  printf '\n# Updated fixture\n' >>"$scratch/new-tools/backup.sh"
  touch "$scratch/reject-tools"
  reject '' install_release_tools "$scratch/new-tools" "$root"
  diff -r "$scratch/old-tools" "$root/deploy"
  rm -- "$scratch/reject-tools"
  install_release_tools "$scratch/new-tools" "$root"
  cmp "$scratch/new-tools/backup.sh" "$root/deploy/backup.sh"
  cmp "$scratch/new-tools/compose.yml" "$root/deploy/compose.yml"
)
caddy_host="$scratch/Caddyfile"
caddy_config=/etc/caddy/Caddyfile
caddy_container=fixture-caddy
snippet="$repo/deploy/Caddyfile.roznama"
fixture_compose=$(command -v docker)
docker_local() {
  local filename file source destination
  case "$*" in
    'ps -q') printf '%s\n' fixture-caddy other-app ;;
    'container inspect fixture-caddy other-app')
      source=$caddy_host destination=$caddy_config
      if [[ -e $scratch/directory-mount ]]; then
        source=${caddy_host%/*} destination=${caddy_config%/*}
      fi
      jq -n --arg source "$source" --arg destination "$destination" --arg flag "${caddy_flag:-}" '
        [{Id:"fixture-caddy",Path:"caddy",Args:(["run","--config","/etc/caddy/Caddyfile"] + (if $flag=="" then [] else [$flag] end)),
          Mounts:[{Type:"bind",Source:$source,Destination:$destination,RW:true}],
          HostConfig:{NetworkMode:"host"}},
         {Id:"other-app",Path:"app",Args:[],Mounts:[]}]'
      ;;
    'exec -u 0 fixture-caddy mktemp /etc/caddy/.roznama-XXXXXX') echo /etc/caddy/.roznama-fixture ;;
    'exec -i -u 0 fixture-caddy tee /etc/caddy/.roznama-fixture') cat >"$scratch/container-candidate" ;;
    'exec -u 0 fixture-caddy cat /etc/caddy/.roznama-fixture') cat "$scratch/container-candidate" ;;
    'exec -u 0 fixture-caddy cat /etc/caddy/.roznama-'*)
      filename=${!#}
      cat "${caddy_host%/*}/${filename##*/}"
      ;;
    'exec -u 0 fixture-caddy rm -f -- /etc/caddy/.roznama-fixture') rm -f "$scratch/container-candidate" ;;
    *'fixture-caddy caddy adapt --adapter caddyfile --config '*)
      filename=${!#}
      file=$caddy_host
      if [[ $filename != "$caddy_config" ]]; then
        if [[ -e $scratch/directory-mount ]]; then file="${caddy_host%/*}/${filename##*/}"
        else file="$scratch/container-candidate"; fi
      fi
      if grep -q '^debug-fixture' "$file"; then echo '{"logging":{"logs":{"default":{"level":"DEBUG"}}}}'
      elif grep -q '^conflict-fixture' "$file"; then echo '{"match":[{"host":["roznama.bandai.sa"]}]}'
      elif grep -q '^# BEGIN ROZNAMA STAGING' "$file"; then
        echo '{"routes":[{"match":[{"host":["roznama.bandai.sa"]}]}],"errors":{"routes":[{"match":[{"host":["roznama.bandai.sa"]}]}]}}'
      else echo '{}'
      fi ;;
    *'fixture-caddy caddy validate --adapter caddyfile --config '*)
      echo validate >>"$MOCK_TRACE"
      filename=${!#}
      if [[ -e $scratch/expect-unpublished ]]; then cmp -s "$scratch/original" "$caddy_host" || return 1; fi
      if [[ -e $scratch/change-during-validation ]]; then
        printf '\n# fixture operator edit\n' >>"$caddy_host"
      fi
      [[ ! -e $scratch/bad-candidate || $filename == "$caddy_config" ]]
      ;;
    'exec fixture-caddy caddy reload --adapter caddyfile --config /etc/caddy/Caddyfile')
      echo reload >>"$MOCK_TRACE"
      if [[ -e $scratch/kill-before-reload ]]; then kill -KILL "$BASHPID"; fi
      if [[ -e $scratch/bad-reload ]] && grep -q '^# BEGIN ROZNAMA STAGING' "$caddy_host"; then return 1; fi
      cp "$caddy_host" "$scratch/active"
      ;;
    'exec fixture-caddy cat /etc/caddy/Caddyfile') cat "$caddy_host" ;;
    compose*) "$fixture_compose" --context default "$@" ;;
    *) return 74 ;;
  esac
}
printf 'other.example.test {\n\trespond "other"\n}' >"$scratch/original"
cp "$scratch/original" "$caddy_host"
detect_caddy
[[ $caddy_container == fixture-caddy && $caddy_config == /etc/caddy/Caddyfile ]]
for flag in -w -r -ew --watch --resume; do
  caddy_flag=$flag reject 'Cannot uniquely detect the shared Caddy container and active bind-mounted configuration.' detect_caddy
done
inode=$(stat -c %i "$caddy_host")
touch "$scratch/expect-unpublished"
install_caddy "$snippet"
rm "$scratch/expect-unpublished"
cmp -n "$(wc -c <"$scratch/original")" "$scratch/original" "$caddy_host"
[[ $(stat -c %i "$caddy_host") == "$inode" ]]
[[ $(grep -c '^# BEGIN ROZNAMA STAGING' "$caddy_host") == 1 ]]
[[ $(cat "$MOCK_TRACE") == $'validate\nreload' ]]
cp "$caddy_host" "$scratch/installed"
cmp "$scratch/installed" "$scratch/active"
# Disk and runtime can diverge. Revalidate and load the installed bytes.
cp "$scratch/original" "$scratch/active"
install_caddy "$snippet"
cmp "$scratch/installed" "$caddy_host"
cmp "$scratch/installed" "$scratch/active"

for conflict in conflict-fixture debug-fixture; do
  printf '%s\n' "$conflict" >"$caddy_host"
  cp "$caddy_host" "$scratch/before-caddy"
  reject 'Shared Caddy has debug logging or a conflicting staging hostname.' install_caddy "$snippet"
  cmp "$scratch/before-caddy" "$caddy_host"
done
cp "$scratch/original" "$caddy_host"
: >"$MOCK_TRACE"
touch "$scratch/bad-candidate"
reject 'The running Caddy container rejected the full candidate.' install_caddy "$snippet"
cmp "$scratch/original" "$caddy_host"
[[ $(cat "$MOCK_TRACE") == validate ]]
rm "$scratch/bad-candidate"
: >"$MOCK_TRACE"
touch "$scratch/bad-reload"
reject 'Caddy could not reload the validated configuration.' install_caddy "$snippet"
cmp "$scratch/original" "$caddy_host"
[[ $(cat "$MOCK_TRACE") == $'validate\nreload\nvalidate\nreload' ]]
rm "$scratch/bad-reload"
root_copy="$root/state/caddy/original"
cmp "$scratch/original" "$root_copy"
[[ $(stat -c '%a' "$root_copy") == 600 ]]

(
  # Fail one inode-preserving write after truncation. The restore uses the same inode.
  cat() {
    if [[ ${1:-} == -- && ${2:-} == */.roznama-publish-* && ! -e $scratch/short-write ]]; then
      touch "$scratch/short-write"
      head -c 8 -- "$2"
      return 1
    fi
    command cat "$@"
  }
  reject 'Cannot publish the validated Caddyfile.' install_caddy "$snippet"
  [[ -e $scratch/short-write ]]
  cmp "$scratch/original" "$caddy_host"
  [[ $(stat -c %i "$caddy_host") == "$inode" ]]
)
touch "$scratch/kill-before-reload"
reject '' install_caddy "$snippet"
rm "$scratch/kill-before-reload"
cmp "$scratch/installed" "$caddy_host"
cmp "$scratch/original" "$scratch/active"
install_caddy "$snippet"
cmp "$scratch/installed" "$scratch/active"
cmp "$scratch/original" "$root_copy"

cp "$scratch/original" "$caddy_host"
(
  pending="$root/state/caddy/pending"
  rm() {
    if [[ ${3:-} == "$pending" ]]; then
      command rm -- "$pending/inode"
      kill -KILL "$BASHPID"
    fi
    command rm "$@"
  }
  mv() {
    command mv "$@" || return 1
    if [[ ${3:-} == "$pending" ]]; then kill -KILL "$BASHPID"; fi
  }
  reject '' install_caddy "$snippet"
)
cmp "$scratch/installed" "$scratch/active"
install_caddy "$snippet"
[[ ! -e $root/state/caddy/pending ]]

mkdir "$scratch/shared"
caddy_host="$scratch/shared/Caddyfile"
cp "$scratch/original" "$caddy_host"
touch "$scratch/directory-mount"
detect_caddy
[[ $caddy_single == false ]]
inode=$(stat -c %i "$caddy_host")
touch "$scratch/change-during-validation"
reject 'Shared Caddyfile changed during validation.' install_caddy "$snippet"
rm "$scratch/change-during-validation"
grep -qx '# fixture operator edit' "$caddy_host"
if grep -q '^# BEGIN ROZNAMA STAGING' "$caddy_host"; then
  printf '%s\n' 'Rejected edit left a staging block on disk.' >&2
  exit 1
fi
[[ $(stat -c %i "$caddy_host") == "$inode" ]]
[[ ! -e $root/state/caddy/pending ]]
cp "$scratch/original" "$caddy_host"
install_caddy "$snippet"
[[ $(stat -c %i "$caddy_host") != "$inode" ]]
cmp "$scratch/installed" "$caddy_host"
cmp "$scratch/installed" "$scratch/active"

ss() { if [[ -e $scratch/listener ]]; then printf '%s\n' 'LISTEN 0 20 0.0.0.0:13210 0.0.0.0:*'; fi; }
owns_loopback_port 13210 ''
touch "$scratch/listener"
reject '' owns_loopback_port 13210 ''
reject '' owns_loopback_port 13210 fixture-web
keyfile="$scratch/ssh"
ssh-keygen -q -t ed25519 -N '' -f "$keyfile"
read -r public_type public_material _ <"$keyfile.pub"
key=$(normalize_key "$public_type $public_material fixture")
[[ $key == "$public_type $public_material" ]]
reject '' normalize_key $'ssh-ed25519 invalid\nother-key'
reject '' normalize_key 'ssh-rsa invalid'
# sudo -l only matches the entry point once it exists, so the account step must follow it.
steps=$(declare -f main | grep -oE '^ *(install_entrypoint|install_account) ' | tr -d ' ' | paste -sd ' ')
[[ $steps == 'install_entrypoint install_account' ]]
printf '%s\n' 'Bootstrap environment, timer rendering, key, port, Caddy detection, preservation, validation and rollback passed.'
