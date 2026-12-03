#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

repo="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
source "$repo/deploy/bootstrap-staging.sh"
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
home="$scratch/account"
sudoers="$scratch/sudoers"
trace="$scratch/sshd"
account=roznama-stage-deploy
key='ssh-ed25519 fixture-public-key'
forced='/usr/bin/sudo -n /usr/local/sbin/roznama-cd staging'
rule="$account ALL=(root) NOPASSWD: /usr/local/sbin/roznama-cd staging"

getent() { printf '%s:x:1001:1001::%s:/bin/sh\n' "$account" "$home"; }
id() { printf '%s\n' "$account"; }
passwd() { printf '%s %s\n' "$account" "${password_status:-L}"; }
record_host_key() { :; }
install() {
  local -a args=()
  while (($#)); do
    case "$1" in -o|-g) shift 2 ;; *) args+=("$1"); shift ;; esac
  done
  command install "${args[@]}"
}
sshd() {
  printf '%s\n' "$*" >>"$trace"
  [[ $# == 3 && $1 == -T && $2 == -C ]] || return 1
  printf '%s\n' 'port 22' 'pubkeyauthentication yes' \
    "authorizedkeysfile ${authorized_keys_file:-.ssh/authorized_keys}" 'authenticationmethods any' \
    "passwordauthentication ${password_auth:-no}" \
    "kbdinteractiveauthentication ${interactive_auth:-no}"
}
visudo() {
  [[ $1 == -cf ]] &&
    grep -Fxq "Defaults:$account env_reset, !setenv" "$2" &&
    grep -Fxq "$rule" "$2"
}
sudo() {
  [[ $1 == -l && $2 == -U && $3 == "$account" ]]
  shift 3
  if [[ -e $scratch/broad-grant ]]; then
    printf '    (ALL) NOPASSWD: ALL\n'
    return 0
  fi
  if [[ ! -f $sudoers ]]; then
    [[ -z $* ]] || return 1
    printf 'User %s is not allowed to run sudo on x.\n' "$account"
    return 0
  fi
  grep -Fxq "$rule" "$sudoers" || return 1
  case "$*" in
    '') printf '    (root) NOPASSWD: /usr/local/sbin/roznama-cd staging\n' ;;
    '/usr/local/sbin/roznama-cd staging') return 0 ;;
    *) return 1 ;;
  esac
}
reject() {
  local expected=$1
  if (install_account "$key" "$home" "$sudoers") >"$scratch/rejected" 2>&1; then
    printf '%s\n' 'Unsafe deploy account was accepted.' >&2
    return 1
  fi
  if ! grep -Fxq -- "$expected" "$scratch/rejected"; then
    printf 'Missing expected rejection: %s\n' "$expected" >&2
    return 1
  fi
}

password_status=P reject 'Deploy user password is unlocked.'
for ignored in none /etc/ssh/deploy-keys; do
  authorized_keys_file=$ignored reject 'The effective SSH configuration does not read the managed deploy key.'
  [[ ! -e $sudoers && ! -e $home/.ssh/authorized_keys ]]
done
[[ ! -e $sudoers && ! -e $home/.ssh/authorized_keys ]]

for auth in password keyboard-interactive; do
  : >"$trace"
  if [[ $auth == password ]]; then
    password_auth=yes install_account "$key" "$home" "$sudoers" 2>"$scratch/warning"
  else
    interactive_auth=yes install_account "$key" "$home" "$sudoers" 2>"$scratch/warning"
  fi
  [[ $(cat "$trace") == "-T -C user=$account,host=x,addr=203.0.113.10" ]]
  grep -iq "^warning:.*$auth" "$scratch/warning"
  [[ $(cat "$home/.ssh/authorized_keys") == "restrict,command=\"$forced\" $key" ]]
done
rm -- "$sudoers" "$home/.ssh/authorized_keys"

touch "$scratch/broad-grant"
reject 'Deploy account has broader sudo access.'
[[ ! -e $sudoers && ! -e $home/.ssh/authorized_keys ]]
rm "$scratch/broad-grant"
install_account "$key" "$home" "$sudoers" 2>"$scratch/warning"
[[ ! -s $scratch/warning ]]
[[ $(cat "$home/.ssh/authorized_keys") == "restrict,command=\"$forced\" $key" ]]
[[ $(stat -c '%a' "$sudoers") == 440 ]]
sudo -l -U "$account" /usr/local/sbin/roznama-cd staging
if sudo -l -U "$account" /usr/local/sbin/roznama-cd production ||
  sudo -l -U "$account" /bin/sh; then exit 1; fi
authorized_keys_file='%h/.ssh/authorized_keys /etc/ssh/other' install_account "$key" "$home" "$sudoers"
authorized_keys_file="$home/.ssh/authorized_keys" install_account "$key" "$home" "$sudoers"
install_account "$key" "$home" "$sudoers"
printf '%s\n' 'Read-only SSH audit, locked password, forced command, exact sudo grant and idempotence passed.'
