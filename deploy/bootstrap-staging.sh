#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

bootstrap_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
source "$bootstrap_dir/host-lib.sh"
staging_domain=roznama.bandai.sa
node_base='node:22.23.2-bookworm-slim@sha256:48e4b67d85f87bd551df43704e24d252f56cc5f8e9718841aace50f19948f0f9'

normalize_key() (
  local supplied=$1 material kind comment temporary
  [[ $supplied != *$'\n'* && $supplied != *$'\r'* ]] || fail 'Provide exactly one SSH public key.'
  read -r kind material comment <<<"$supplied"
  [[ $kind == ssh-ed25519 && $material =~ ^[A-Za-z0-9+/]{68}$ ]] || fail 'An Ed25519 public key is required.'
  temporary=$(mktemp)
  trap 'rm -f -- "$temporary"' EXIT
  printf '%s %s\n' "$kind" "$material" >"$temporary"
  ssh-keygen -lf "$temporary" >/dev/null 2>&1 || fail 'Invalid SSH public key.'
  cat "$temporary"
)

vapid_material() {
  docker_local run --pull never --rm --log-driver none --network none --entrypoint node "$node_base" -e '
    const {generateKeyPairSync}=require("node:crypto");
    const {x,y,d}=generateKeyPairSync("ec",{namedCurve:"prime256v1"}).privateKey.export({format:"jwk"});
    const publicKey=Buffer.concat([Buffer.from([4]),Buffer.from(x,"base64url"),Buffer.from(y,"base64url")]);
    if(publicKey.length!==65 || Buffer.from(d,"base64url").length!==32) process.exit(1);
    console.log(publicKey.toString("base64url"),d);
  ' 2>/dev/null
}
check_vapid() {
  printf '%s\n%s\n' "$1" "$2" |
    docker_local run --pull never --rm --log-driver none --network none -i --entrypoint node "$node_base" -e '
      const {createECDH}=require("node:crypto");
      const [pub,secret]=require("node:fs").readFileSync(0,"utf8").trim().split("\n");
      const key=createECDH("prime256v1");
      key.setPrivateKey(Buffer.from(secret,"base64url"));
      if(key.getPublicKey("base64url")!==pub) process.exitCode=1;
    ' >/dev/null 2>&1
}
resolve_environment() {
  jq -n --arg file "$1" '{services:{input:{image:"roznama:bootstrap",env_file:[$file]}}}' |
    docker_local compose -p roznama_staging --env-file /dev/null -f - config --format json 2>/dev/null |
    jq -ce '.services.input.environment'
}

write_environment() (
  local email=$1 fingerprint=$2 material public private resolved workspace
  private_file "$env_file" || fail 'Staging requires a root-owned mode-0600 environment file.'
  workspace=$(mktemp -d "$root/.environment-XXXXXX")
  trap 'rm -rf -- "$workspace"' EXIT
  trap 'exit 1' HUP INT TERM
  cp -- "$env_file" "$workspace/original" || fail 'Cannot copy staging configuration.'
  resolved=$(resolve_environment "$workspace/original") || fail 'Compose cannot read staging configuration.'
  material=$(python3 -I "$bootstrap_dir/staging-env.py" inspect "$workspace/original" "$root" "$email" "$fingerprint" 3<<<"$resolved") ||
    fail 'Cannot read staging configuration.'
  if [[ -n $material ]]; then
    read -r public private <<<"$material"
    check_vapid "$public" "$private" || fail 'Stored VAPID keys are not a pair.'
  else
    material=$(vapid_material) || fail 'Cannot generate staging VAPID keys.'
  fi
  printf '%s\n' "$material" |
    python3 -I "$bootstrap_dir/staging-env.py" write "$workspace/original" "$root" "$email" "$fingerprint" 3<<<"$resolved" >"$workspace/candidate" ||
    fail 'Cannot prepare staging configuration.'
  ROZNAMA_IMAGE=roznama:bootstrap docker_local compose -p roznama_staging --env-file "$workspace/candidate" \
    -f "$bootstrap_dir/compose.yml" config --quiet >/dev/null 2>&1 ||
    fail 'Compose rejected the staging configuration.'
  cmp -s "$workspace/original" "$env_file" || fail 'Staging configuration changed during bootstrap.'
  if ! cmp -s "$workspace/candidate" "$env_file"; then
    sync -- "$workspace/candidate" && mv -fT -- "$workspace/candidate" "$env_file" && sync -- "$root" ||
      fail 'Cannot publish staging configuration.'
  fi
)

detect_caddy() {
  local running matched metadata
  running=$(docker_local ps -q 2>/dev/null) || fail 'Cannot list running containers.'
  [[ -n $running ]] || fail 'No running container mounts the shared Caddy configuration.'
  local ids
  mapfile -t ids <<<"$running"
  metadata=$(docker_local container inspect "${ids[@]}" 2>/dev/null) || fail 'Cannot inspect running containers.'
  matched=$(jq -ce --arg host "$caddy_host" '
    [ .[] | select((.Path | split("/") | last)=="caddy" and .HostConfig.NetworkMode=="host") |
      select((.Args[0]=="run") and (all(.Args[]; test("^--(watch|resume)(=|$)|^-e*[wr]") | not))) |
      . as $container | .Args as $args |
      [range(0; $args|length) as $i |
        if $args[$i]=="--config" then $args[$i+1]
        elif ($args[$i] | startswith("--config=")) then $args[$i] | ltrimstr("--config=")
        else empty end] as $paths |
      select(($paths|length)==1 and ($paths[0] | startswith("/"))) |
      .Mounts[] | select(.Type=="bind") |
      . as $mount |
      select(($mount.Source==$host and $mount.Destination==$paths[0]) or
        (($host | startswith($mount.Source + "/")) and
          ($mount.Destination + ($host | ltrimstr($mount.Source)))==$paths[0])) |
      {id:$container.Id,config:$paths[0],single:($mount.Source==$host)}
    ] | unique | select(length==1) | .[0]
  ' <<<"$metadata" 2>/dev/null) || fail 'Cannot uniquely detect the shared Caddy container and active bind-mounted configuration.'
  caddy_container=$(jq -er .id <<<"$matched")
  caddy_config=$(jq -er .config <<<"$matched")
  caddy_single=$(jq -r .single <<<"$matched")
}

caddy() {
  local path=${2:-$caddy_config}
  local -a user=()
  if [[ $path != "$caddy_config" ]]; then user=(-u 0); fi
  docker_local exec "${user[@]}" "$caddy_container" caddy "$1" --adapter caddyfile --config "$path"
}
audit_caddy() {
  local expected=$1 adapted
  adapted=$(caddy adapt "${2:-$caddy_config}" 2>/dev/null) || return 1
  jq -e --arg domain "$staging_domain" --argjson count "$expected" '
    all(.logging.logs[]?; (.level // "" | ascii_upcase) != "DEBUG") and
    ([.. | objects | .host? | arrays | .[] | ascii_downcase | rtrimstr(".") |
      select(.==$domain or .=="*.bandai.sa" or .=="*")] | unique | length==$count)
  ' <<<"$adapted" >/dev/null 2>&1
}

publish_caddy() (
  local source=$1 expected=$2 inode=$3 temporary
  temporary=$(mktemp "${caddy_host%/*}/.roznama-publish-XXXXXX") || return 1
  trap 'rm -f -- "$temporary"' EXIT
  cat -- "$source" >"$temporary" && cmp -s "$source" "$temporary" &&
    chmod --reference="$caddy_host" "$temporary" &&
    chgrp --reference="$caddy_host" "$temporary" && sync -- "$temporary" || return 1
  [[ $(stat -c '%d:%i' "$caddy_host") == "$inode" ]] || return 1
  if [[ -n $expected ]]; then cmp -s "$expected" "$caddy_host" || return 1; fi
  if "$caddy_single"; then
    cat -- "$temporary" >"$caddy_host" && sync -- "$caddy_host" || return 1
  else
    mv -fT -- "$temporary" "$caddy_host" && sync -- "${caddy_host%/*}" || return 1
  fi
  cmp -s "$source" "$caddy_host"
)

install_caddy() (
  local snippet=$1 recovery="$root/state/caddy" pending work block original candidate inode staged='' host_stage=''
  local rollback=false activated=false
  owned_path file "$caddy_host" && owned_path dir "${caddy_host%/*}" ||
    fail 'Shared Caddyfile or its directory has unsafe ownership.'
  if [[ ! -e $recovery && ! -L $recovery ]]; then install -d -m 0700 -- "$recovery"; fi
  owned_path dir "$recovery" && [[ $(stat -c %a "$recovery") == 700 ]] ||
    fail 'The Caddy recovery directory is unsafe.'
  sync -- "$root/state" || fail 'Cannot make the Caddy recovery directory durable.'
  pending="$recovery/pending"
  work=$(mktemp -d "$recovery/.candidate-XXXXXX")

  clear_pending() {
    local retired
    retired=$(mktemp -d "$work/.retired-XXXXXX") || return 1
    mv -T -- "$pending" "$retired/pending" && sync -- "$retired" "$recovery"
  }

  restore_caddy() {
    local current
    current=$(stat -c '%d:%i' "$caddy_host") || return 1
    # A failed in-place copy can leave any prefix of the candidate on the same inode.
    # An atomic rename either published the whole candidate or left the original.
    if "$caddy_single"; then
      [[ $current == "$inode" ]] &&
        { cmp -s "$original" "$caddy_host" ||
          cmp -s -n "$(stat -c %s "$caddy_host")" "$candidate" "$caddy_host"; } || return 1
    else
      cmp -s "$candidate" "$caddy_host" || cmp -s "$original" "$caddy_host" || return 1
    fi
    if ! cmp -s "$original" "$caddy_host"; then
      publish_caddy "$original" '' "$current" || return 1
    fi
    caddy validate >/dev/null 2>&1 && caddy reload >/dev/null 2>&1 || return 1
    clear_pending
  }
  cleanup_caddy() {
    local result=$?
    trap - EXIT
    trap '' HUP INT TERM
    if "$rollback" && ! restore_caddy; then
      printf '%s\n' 'Shared Caddy recovery failed. The original and pending files are retained.' >&2
      result=1
    fi
    if [[ -n $host_stage ]]; then
      rm -f -- "$host_stage" || result=1
    elif [[ -n $staged ]]; then
      docker_local exec -u 0 "$caddy_container" rm -f -- "$staged" >/dev/null 2>&1 || result=1
    fi
    rm -rf -- "$work"
    exit "$result"
  }
  trap cleanup_caddy EXIT
  trap 'exit 1' HUP INT TERM

  if [[ -e $pending || -L $pending ]]; then
    owned_path dir "$pending" && private_file "$pending/original" &&
      private_file "$pending/candidate" && private_file "$pending/inode" ||
      fail 'The Caddy transaction record is unsafe.'
    original="$pending/original"
    candidate="$pending/candidate"
    read -r inode <"$pending/inode"
    if cmp -s "$candidate" "$caddy_host"; then
      # The previous process published the bytes and can have stopped before reload.
      rollback=true
      docker_local exec "$caddy_container" cat "$caddy_config" 2>/dev/null | cmp -s "$candidate" - &&
        audit_caddy 1 && caddy validate >/dev/null 2>&1 && caddy reload >/dev/null 2>&1 ||
        fail 'Cannot activate the pending Caddy configuration.'
      rollback=false
      clear_pending || fail 'Cannot clear the Caddy transaction.'
      activated=true
    else
      restore_caddy || fail 'Cannot recover the interrupted Caddy publication.'
    fi
  fi

  block="$work/block"
  inode=$(stat -c '%d:%i' "$caddy_host")
  mkdir "$work/transaction"
  original="$work/transaction/original"
  candidate="$work/transaction/candidate"
  cat -- "$caddy_host" >"$original" || fail 'Cannot save the shared Caddyfile.'
  docker_local exec "$caddy_container" cat "$caddy_config" 2>/dev/null | cmp -s "$original" - ||
    fail 'Caddy does not see the same file as the host.'
  {
    printf '# BEGIN ROZNAMA STAGING\n'
    sed -e "s/__ROZNAMA_DOMAIN__/$staging_domain/g" -e 's/__ROZNAMA_BIND_PORT__/13210/g' "$snippet"
    printf '# END ROZNAMA STAGING\n'
  } >"$block" || fail 'Cannot render the staging Caddy site.'
  if grep -q '^# \(BEGIN\|END\) ROZNAMA STAGING' "$original"; then
    [[ $(grep -c '^# BEGIN ROZNAMA STAGING$' "$original") == 1 &&
       $(grep -c '^# END ROZNAMA STAGING$' "$original") == 1 ]] &&
      sed -n '/^# BEGIN ROZNAMA STAGING$/,/^# END ROZNAMA STAGING$/p' "$original" | cmp -s "$block" - &&
      audit_caddy 1 || fail 'An existing Caddy block conflicts with staging.'
    if ! "$activated"; then
      caddy validate >/dev/null 2>&1 && caddy reload >/dev/null 2>&1 ||
        fail 'The existing Caddy configuration could not be activated.'
    fi
    return
  fi
  audit_caddy 0 || fail 'Shared Caddy has debug logging or a conflicting staging hostname.'
  { cat "$original"; printf '\n\n'; cat "$block"; } >"$candidate" || fail 'Cannot stage Caddy configuration.'
  # Stage beside the container's config so relative imports use the same directory.
  if "$caddy_single"; then
    staged=$(docker_local exec -u 0 "$caddy_container" mktemp "${caddy_config%/*}/.roznama-XXXXXX" 2>/dev/null) ||
      fail 'Cannot stage a candidate inside the running Caddy container.'
    docker_local exec -i -u 0 "$caddy_container" tee "$staged" <"$candidate" >/dev/null 2>&1 ||
      fail 'Cannot copy the candidate inside the running Caddy container.'
  else
    host_stage=$(mktemp "${caddy_host%/*}/.roznama-XXXXXX")
    cat -- "$candidate" >"$host_stage" || fail 'Cannot stage a candidate beside the shared Caddyfile.'
    staged="${caddy_config%/*}/${host_stage##*/}"
  fi
  docker_local exec -u 0 "$caddy_container" cat "$staged" 2>/dev/null | cmp -s "$candidate" - &&
    audit_caddy 1 "$staged" && caddy validate "$staged" >/dev/null 2>&1 ||
    fail 'The running Caddy container rejected the full candidate.'
  [[ $(stat -c '%d:%i' "$caddy_host") == "$inode" ]] && cmp -s "$original" "$caddy_host" ||
    fail 'Shared Caddyfile changed during validation.'
  if [[ -e $recovery/original || -L $recovery/original ]]; then
    private_file "$recovery/original" || fail 'The Caddy recovery copy is unsafe.'
  else
    atomic_write "$recovery/original" <"$original" || fail 'Cannot retain the original Caddyfile.'
  fi
  printf '%s\n' "$inode" >"$work/transaction/inode"
  sync -- "$original" "$candidate" "$work/transaction/inode" "$work/transaction" &&
    mv -T -- "$work/transaction" "$pending" && sync -- "$recovery" ||
    fail 'Cannot record the durable Caddy transaction.'
  original="$pending/original"
  candidate="$pending/candidate"
  if [[ $(stat -c '%d:%i' "$caddy_host") != "$inode" ]] || ! cmp -s "$original" "$caddy_host"; then
    clear_pending || fail 'Cannot clear the unpublished Caddy transaction.'
    fail 'Shared Caddyfile changed during bootstrap.'
  fi
  rollback=true
  publish_caddy "$candidate" "$original" "$inode" || fail 'Cannot publish the validated Caddyfile.'
  docker_local exec "$caddy_container" cat "$caddy_config" 2>/dev/null | cmp -s "$candidate" - &&
    caddy reload >/dev/null 2>&1 || fail 'Caddy could not reload the validated configuration.'
  rollback=false
  clear_pending || fail 'Cannot clear the Caddy transaction.'
)

render_units() {
  local deploy_tree=$1 destination=$2 deploy_root=$3 name
  for name in dispatch backup; do
    sed "s/roznama-$name.service/roznama-staging-$name.service/g" "$deploy_tree/systemd/roznama-$name.timer" \
      >"$destination/roznama-staging-$name.timer" || return 1
    cat >"$destination/roznama-staging-$name.service" <<UNIT
[Unit]
Description=Roznama staging $name
Requires=docker.service
After=docker.service

[Service]
Type=oneshot
ExecStart=/usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin TZ=Asia/Riyadh HOME=/root /bin/bash $deploy_root/deploy/release.sh job $deploy_root roznama_staging $name
UNIT
  done
}

install_release_tools() (
  local source=$1 deploy_root=$2 next target="$2/deploy" script
  if [[ -e $target || -L $target ]]; then owned_path dir "$target" || return 1; fi
  next=$(mktemp -d "$deploy_root/.release-tools-XXXXXX") || return 1
  trap 'rm -rf -- "$next"' EXIT
  for script in active-database.sh backup.sh host-lib.sh release.sh restore.sh; do
    install -o root -g root -m 0700 -- "$source/$script" "$next/$script" || return 1
  done
  install -o root -g root -m 0600 -- "$source/compose.yml" "$next/compose.yml" || return 1
  sync -- "$next/"* "$next" || return 1
  # An existing nonempty directory needs an atomic Linux directory exchange.
  python3 -I - "$next" "$target" <<'PYTHON' || return 1
import ctypes
import os
import sys

source, target = map(os.fsencode, sys.argv[1:])
if os.path.exists(target):
    renameat2 = ctypes.CDLL(None, use_errno=True).renameat2
    # RENAME_EXCHANGE and AT_FDCWD from the Linux renameat2 interface.
    if renameat2(-100, source, -100, target, 2) != 0:
        error = ctypes.get_errno()
        raise OSError(error, os.strerror(error))
else:
    os.rename(source, target)
PYTHON
  sync -- "$deploy_root"
)

install_entrypoint() (
  local source=$1 destination=$2 next
  next=$(mktemp "${destination%/*}/.roznama-cd-XXXXXX") || return 1
  trap 'rm -f -- "$next"' EXIT
  install -o root -g root -m 0755 -- "$source" "$next" &&
    sync -- "$next" && mv -fT -- "$next" "$destination" && sync -- "${destination%/*}"
)

record_host_key() {
  local effective=$1 identities leaf public host
  identities="$(awk '$1=="hostkey" {print $2}' <<<"$effective")"
  while IFS= read -r leaf; do
    if [[ $leaf == *_ed25519_key && -f $leaf.pub ]]; then
      [[ -z ${host:-} ]] || fail 'Multiple SSH host Ed25519 keys are configured.'
      host=$leaf.pub
    fi
  done <<<"$identities"
  [[ -n ${host:-} ]] || fail 'No SSH Ed25519 host key was found.'
  public=$(normalize_key "$(cat -- "$host")") || fail 'SSH host public key is invalid.'
  leaf=$(ssh-keyscan -T 5 -p 22 -t ed25519 127.0.0.1 2>/dev/null | awk '$2 == "ssh-ed25519" {print $2, $3}')
  [[ $leaf == "$public" ]] || fail 'The active SSH host key differs from the configured key.'
  host_known="158.220.80.120 $public"
  host_fingerprint=$(ssh-keygen -lf "$host")
}

exact_sudo_grant() {
  awk -v minimum="${2:-1}" '
    /^ +\(/ {
      count++
      if ($0 !~ /^ +\(root\) NOPASSWD: \/usr\/local\/sbin\/roznama-cd staging$/) bad=1
    }
    END {exit !(count>=minimum && count<=1 && !bad)}
  ' <<<"$1"
}

install_account() {
  local key=$1 home=$2 sudoers=$3 account=roznama-stage-deploy
  local temporary line word effective allowed groups entry listing path paths key_path_found=false
  local command='/usr/bin/sudo -n /usr/local/sbin/roznama-cd staging'
  if ! getent passwd "$account" >/dev/null; then
    useradd --system --user-group --no-create-home --home-dir "$home" --shell /bin/sh "$account" ||
      fail 'Cannot create staging deploy user.'
  fi
  entry=$(getent passwd "$account")
  [[ $entry == *":$home:/bin/sh" ]] || fail 'Existing deploy user has an unexpected home or shell.'
  groups=$(id -Gn "$account")
  [[ $groups == "$account" ]] || fail 'Deploy user has unexpected groups.'
  [[ $(passwd -S "$account" | awk '{print $2}') == L ]] || fail 'Deploy user password is unlocked.'
  for directory in "$home" "$home/.ssh"; do
    if [[ -e $directory || -L $directory ]]; then owned_path dir "$directory" || fail 'Deploy SSH directory is unsafe.'; fi
    install -d -o root -g root -m 0755 -- "$directory"
  done
  for word in .ssh/authorized_keys2 .ssh/environment .ssh/rc; do
    [[ ! -e $home/$word && ! -L $home/$word ]] || fail 'Deploy account has another SSH credential or startup file.'
  done
  effective=$(sshd -T -C "user=$account,host=x,addr=203.0.113.10" 2>/dev/null) ||
    fail 'Cannot read the effective SSH configuration.'
  paths=$(awk '$1=="authorizedkeysfile" {$1=""; print; exit}' <<<"$effective")
  local -a key_paths
  read -r -a key_paths <<<"$paths"
  for path in "${key_paths[@]}"; do
    if [[ $path == .ssh/authorized_keys || $path == "$home/.ssh/authorized_keys" || $path == %h/.ssh/authorized_keys ]]; then
      key_path_found=true
    fi
  done
  "$key_path_found" || fail 'The effective SSH configuration does not read the managed deploy key.'
  if grep -Eq '^(passwordauthentication|kbdinteractiveauthentication) yes$' <<<"$effective"; then
    printf 'Warning: The SSH audit found password or keyboard-interactive authentication enabled for %s.\n' "$account" >&2
  fi
  record_host_key "$effective"
  line="restrict,command=\"$command\" $key"
  if [[ -e $home/.ssh/authorized_keys || -L $home/.ssh/authorized_keys ]]; then
    owned_path file "$home/.ssh/authorized_keys" &&
      [[ $(cat "$home/.ssh/authorized_keys") == "$line" ]] ||
      fail 'Deploy account has a different authorized key.'
  fi

  allowed="$account ALL=(root) NOPASSWD: /usr/local/sbin/roznama-cd staging"
  temporary=$(mktemp)
  printf 'Defaults:%s env_reset, !setenv\n%s\n' "$account" "$allowed" >"$temporary"
  if ! visudo -cf "$temporary" >/dev/null 2>&1; then
    rm -f -- "$temporary"
    fail 'Staging sudoers validation failed.'
  fi
  if [[ -e $sudoers || -L $sudoers ]]; then
    if ! owned_path file "$sudoers" || ! cmp -s "$temporary" "$sudoers"; then
      rm -f -- "$temporary"
      fail 'Existing staging sudo rule differs.'
    fi
  fi
  if listing=$(sudo -l -U "$account" 2>/dev/null) && ! exact_sudo_grant "$listing" 0; then
    rm -f -- "$temporary"
    fail 'Deploy account has broader sudo access.'
  fi
  install -o root -g root -m 0440 -- "$temporary" "$sudoers"
  rm -f -- "$temporary"
  listing=$(sudo -l -U "$account" 2>/dev/null) && exact_sudo_grant "$listing" &&
    sudo -l -U "$account" /usr/local/sbin/roznama-cd staging >/dev/null 2>&1 &&
    ! sudo -l -U "$account" /usr/local/sbin/roznama-cd production >/dev/null 2>&1 &&
    ! sudo -l -U "$account" /bin/sh >/dev/null 2>&1 ||
    fail 'The exact deploy sudo rule is not active or the account has broader access.'
  printf '%s\n' "$line" | atomic_write "$home/.ssh/authorized_keys"
  chmod 0644 "$home/.ssh/authorized_keys"
}

gpg_fingerprint() {
  local keyring=$1 keys
  if [[ ! -e $keyring && ! -L $keyring ]]; then
    install -d -m 0700 -- "$keyring"
  fi
  owned_path dir "$keyring" && [[ $(stat -c '%a' "$keyring") == 700 ]] ||
    fail 'The staging GnuPG keyring is unsafe.'
  keys=$(gpg --batch --homedir "$keyring" --with-colons --list-secret-keys 2>/dev/null) ||
    fail 'Cannot read the staging GnuPG keyring.'
  if [[ $keys != *$'\nsec:'* && $keys != sec:* ]]; then
    gpg --batch --homedir "$keyring" --passphrase '' --quick-generate-key \
      'Roznama staging backup' default default 0 >/dev/null 2>&1 || fail 'Cannot generate the staging backup key.'
    keys=$(gpg --batch --homedir "$keyring" --with-colons --list-secret-keys 2>/dev/null) ||
      fail 'Cannot verify the generated staging backup key.'
  fi
  awk -F: '
    $1=="sec" {count++; found=1; usable=($12 ~ /S/ && $12 ~ /E/ && $2!="r" && $2!="e")}
    $1=="fpr" && found {key=$10; found=0}
    END {if(count!=1||!usable) exit 1; print key}
  ' <<<"$keys"
}

main() {
  export PATH=/usr/sbin:/usr/bin:/sbin:/bin TZ=Asia/Riyadh
  unset BASH_ENV ENV DOCKER_HOST DOCKER_TLS DOCKER_TLS_VERIFY DOCKER_CERT_PATH DOCKER_CONFIG COMPOSE_FILE COMPOSE_PROJECT_NAME
  [[ $EUID == 0 ]] || fail 'Run staging bootstrap with sudo.'
  root=/opt/roznama-staging
  env_file="$root/.env"
  caddy_host=/opt/caddy/Caddyfile
  local supplied='' keyfile='' admin_email='' key fingerprint host_known host_fingerprint
  local -a tools=(docker curl jq gpg gpgconf sshd sudo visudo ssh-keygen ssh-keyscan systemctl systemd-analyze python3 ss flock)
  while (( $# )); do
    [[ $# -ge 2 ]] || fail 'Missing bootstrap argument value.'
    case "$1" in
      --public-key) [[ -z $supplied ]] || fail 'Duplicate public key.'; supplied=$2 ;;
      --public-key-file) [[ -z $keyfile ]] || fail 'Duplicate public key file.'; keyfile=$2 ;;
      --admin-email) [[ -z $admin_email ]] || fail 'Duplicate owner email.'; admin_email=$2 ;;
      *) fail 'Unknown staging bootstrap argument.' ;;
    esac
    shift 2
  done
  [[ $admin_email =~ ^[A-Za-z0-9_+.-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$ ]] ||
    fail 'Provide a verified owner email.'
  if [[ -n $keyfile ]]; then
    [[ -z $supplied && -f $keyfile && $(stat -c '%s' -- "$keyfile") -le 1024 ]] ||
      fail 'Provide one public key or public key file.'
    supplied=$(cat -- "$keyfile")
  fi
  for tool in "${tools[@]}"; do command -v "$tool" >/dev/null || fail "Missing host tool: $tool."; done
  key=$(normalize_key "$supplied") || fail 'Invalid deploy public key.'
  owned_path dir /opt && owned_path dir "$root" && private_file "$env_file" ||
    fail 'Create the root-owned staging directory and mode-0600 environment file with the SMTP inputs.'
  df -Pk / "$root" | awk 'NR>1 && $4<1048576 {low=1} END {exit low}' ||
    fail 'Staging bootstrap requires at least 1 GiB free.'
  open_lock /run/lock/roznama-cd.lock || fail 'Cannot acquire the deployment lock.'
  [[ $(docker context inspect default --format '{{(index .Endpoints "docker").Host}}' 2>/dev/null) == unix:///var/run/docker.sock ]] &&
    [[ $(docker_local info --format '{{.OSType}}/{{.Architecture}}' 2>/dev/null) =~ ^linux/(amd64|x86_64)$ ]] ||
    fail 'Staging needs the local Linux amd64 Docker engine.'
  local container
  container=$(docker_local ps -q --filter label=com.docker.compose.project=roznama_staging \
    --filter label=com.docker.compose.service=web 2>/dev/null) || fail 'Cannot identify staging web.'
  [[ $container != *$'\n'* ]] && owns_loopback_port 13210 "$container" ||
    fail 'Port 13210 has an unrelated listener.'
  detect_caddy
  owned_path file "$caddy_host" || fail 'The mounted Caddyfile is not root-owned.'

  local image
  for image in postgres:17-alpine "$node_base"; do
    docker_local image inspect "$image" >/dev/null 2>&1 ||
      docker_local image pull "$image" >/dev/null 2>&1 || fail 'Cannot prepare a required bootstrap image.'
  done
  fingerprint=$(gpg_fingerprint "$root/backup-keyring") || fail 'Cannot read the staging backup key fingerprint.'
  gpgconf --homedir "$root/backup-keyring" --kill gpg-agent >/dev/null 2>&1 || true
  write_environment "$admin_email" "$fingerprint"
  local whitelisted='SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASSWORD SMTP_FROM'
  ROZNAMA_IMAGE=roznama:bootstrap docker_local compose -p roznama_staging --env-file "$env_file" \
    -f "$bootstrap_dir/compose.yml" config --format json 2>/dev/null |
    jq -e --arg names "$whitelisted" '
      .services.web.environment as $env | $names | split(" ") |
      all(.[]; ($env[.] | type=="string" and test("\\S")))
    ' >/dev/null || fail 'Compose cannot resolve the complete staging SMTP configuration.'

  local directory
  for directory in deploy state backups status; do
    if [[ -e $root/$directory || -L $root/$directory ]]; then
      owned_path dir "$root/$directory" || fail 'The staging path has unsafe ownership.'
    fi
  done
  install -d -o root -g root -m 0700 "$root/state" "$root/backups"
  install -d -o root -g 1000 -m 2750 "$root/status"
  chown root:1000 "$root/status"
  chmod 2750 "$root/status"

  bootstrap_workspace=$(mktemp -d)
  trap 'rm -rf -- "$bootstrap_workspace"' EXIT
  trap 'exit 1' HUP INT TERM
  render_units "$bootstrap_dir" "$bootstrap_workspace" "$root" || fail 'Cannot generate staging timer units.'
  systemd-analyze verify "$bootstrap_workspace"/*.timer "$bootstrap_workspace"/*.service >/dev/null 2>&1 ||
    fail 'Generated staging units failed systemd validation.'
  install_release_tools "$bootstrap_dir" "$root" || fail 'Cannot publish the staging release tools.'
  install_entrypoint "$bootstrap_dir/cd-entrypoint.sh" /usr/local/sbin/roznama-cd ||
    fail 'Cannot publish the staging release entry point.'
  install_account "$key" /var/lib/roznama-stage-deploy /etc/sudoers.d/roznama-stage-deploy
  local unit
  for unit in "$bootstrap_workspace"/*.timer "$bootstrap_workspace"/*.service; do
    install -o root -g root -m 0644 "$unit" /etc/systemd/system/
  done
  systemctl daemon-reload
  for unit in roznama-staging-fetch.timer roznama-staging-manual-fetch.timer; do
    if [[ $(systemctl show -p LoadState --value "$unit") == loaded ]]; then
      systemctl disable --now "$unit" >/dev/null
    fi
  done
  install_caddy "$bootstrap_dir/Caddyfile.roznama"
  printf '{"origin":"https://roznama.bandai.sa"}\n' | atomic_write "$root/state/bootstrap-ready"
  printf 'Deploy public key: %s\n' "$key"
  printf '%s\n' "$key" | ssh-keygen -lf /dev/stdin
  printf 'SSH host fingerprint: %s\n' "$host_fingerprint"
  printf 'DEPLOY_HOST=158.220.80.120\nDEPLOY_USER=roznama-stage-deploy\nDEPLOY_KNOWN_HOSTS=%s\n' "$host_known"
  printf '%s\n' 'DEPLOY_SSH_PRIVATE_KEY: use the matching private key from your local key file.'
}
if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
  main "$@"
fi
