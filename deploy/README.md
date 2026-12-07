# Roznama operations

## Launch gates

| Gate                            | State    | Evidence                                                                                                           |
| ------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------ |
| Staging DNS A record            | Done     | The owner reports that `roznamaksa.com` points to `158.220.80.120`.                                                |
| Resend SMTP sender              | Done     | The owner reports sender verification.                                                                             |
| Staging host and GHCR           | Pending  | Bootstrap the host and make the package public.                                                                    |
| Staging HTTPS and proxy privacy | Pending  | Make sure that HTTPS is valid, client IP replacement works, and synthetic feed credentials stay out of proxy logs. |
| Staging SMTP delivery           | Pending  | Obtain approval to send one message. Make sure that the message opens the expected fixture event.                  |
| Staging Google OAuth            | Optional | Set both Google credentials to enable it. Email OTP is available separately.                                       |
| Staging device                  | Pending  | Record a device notification, permission flow, and calendar subscription.                                          |
| Independent backup recovery     | Pending  | Verify a copy in B2 and restore from it to a separate database.                                                    |
| Live sources                    | Pending  | Complete the silent first load, make sure that it creates zero notification jobs, and enable the source timers.    |
| Production                      | Pending  | Approve the origin, provision the host account, and set the Environment review gate.                               |

## First staging deploy

Staging uses `/opt/roznama-staging`, Compose project `roznama_staging`, and `127.0.0.1:13210`. Its public origin is `https://roznamaksa.com`. PostgreSQL 17 has no host port.

1. Create the deploy key on your computer.

   ```bash
   ssh-keygen -t ed25519 -a 64 -N '' -C roznama-staging-cd -f ~/.ssh/roznama-staging-cd
   ```

2. On the VPS, make sure that the root-owned SMTP file exists at mode 0600. If the file is missing, install it before continuing. Use only the five settings in [staging.smtp.example](staging.smtp.example). Use Compose quoting for special characters. Bootstrap validates the settings without printing their values.

   ```bash
   sudo bash -c 'f=/opt/roznama-staging/.env; [[ -f $f && ! -L $f && $(stat -c "%u:%g:%a" -- "$f") == 0:0:600 ]]'
   ```

3. Run the pinned bootstrap on the VPS. After the owner approves the PR, the lead fills in its full 40-character head commit SHA. Fill in the public key from `~/.ssh/roznama-staging-cd.pub` and your verified owner email.

   ```bash
   sudo env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin HOME=/root GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null bash -c 'set -euo pipefail; umask 077; [[ $1 =~ ^[a-f0-9]{40}$ ]]; d=$(mktemp -d); trap "rm -rf -- \"$d\"" EXIT; git -C "$d" init -q; git -C "$d" -c fetch.fsckObjects=true -c http.followRedirects=false fetch -q --no-tags --depth=1 https://github.com/0-sayed/roznama.git "$1"; [[ $(git -C "$d" rev-parse --verify "FETCH_HEAD^{commit}") == "$1" ]]; git -C "$d" archive "$1" deploy | tar --no-same-owner -xf - -C "$d"; bash "$d/deploy/bootstrap-staging.sh" --public-key "$2" --admin-email "$3"' _ '<approved-PR-head-SHA>' 'ssh-ed25519 <public-key-text>' '<verified-owner-email>'
   ```

   The command verifies the commit before it extracts the files. Bootstrap requires Linux amd64 and 1 GiB free. It uses the existing Docker engine, shared Caddy, OpenSSH, systemd, Python 3, GnuPG, jq, and Git. It saves the original Caddy configuration at `/opt/roznama-staging/state/caddy/original`.

4. In GitHub, create the `staging` Environment. Choose Selected branches and tags under Deployment branches and tags. Add only `main` as a branch and leave tag rules empty. Add these four Environment secrets.

   | Secret                   | Value                                                   |
   | ------------------------ | ------------------------------------------------------- |
   | `DEPLOY_SSH_PRIVATE_KEY` | Contents of the local `~/.ssh/roznama-staging-cd` file. |
   | `DEPLOY_HOST`            | Host value from bootstrap output.                       |
   | `DEPLOY_KNOWN_HOSTS`     | Exact known-hosts line from bootstrap output.           |
   | `DEPLOY_USER`            | User value from bootstrap output.                       |

   Compare the host fingerprint from bootstrap with your trusted VPS record. Require pull requests and the passing `CI` status check for `main`. Set required approvals to zero so the sole maintainer can merge. Keep “Require approval of the most recent reviewable push” off. Disallow direct pushes and bypass for all users, including admins.

5. Merge the PR into `main`. The deploy runs after CI passes for the merged commit.
6. If the GHCR package is private after the first publish, make it public. Rerun the failed deploy job for the published digest.
7. Make sure that the health response shows the merged commit SHA in `revision`.

   ```bash
   curl -s https://roznamaksa.com/api/health
   ```

Use the reviewed bootstrap again to change the root-owned tooling. Keep application releases in GitHub Actions.

Bootstrap refuses to replace a staging Caddy block that renders a different domain. To change the domain, point the new DNS name at the VPS first. Then delete the lines from `# BEGIN ROZNAMA STAGING` to `# END ROZNAMA STAGING` in the shared Caddyfile, validate, and reload Caddy. Then run the reviewed bootstrap again. It rewrites the origin settings, installs the new block, and records the new origin for releases. Before you run it, set `APP_ORIGIN` and `BETTER_AUTH_URL` to the new HTTPS origin and `ROZNAMA_DOMAIN` to the new hostname in the staging environment file, because bootstrap rejects a different value instead of rewriting it. Also change `SMTP_FROM` to an address on the verified sender domain.

To enable Google sign-in, set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the staging environment file. Register `https://roznamaksa.com/api/auth/callback/google` as the OAuth redirect URI. Use the Google web client ID ending in `.apps.googleusercontent.com` and a secret without whitespace. Bootstrap preserves the pair on reruns. Leave both values empty or absent to use email OTP alone.

After you save `/opt/roznama-staging/.env`, run the next staging release through GitHub Actions to recreate the `web` container. Make sure that the staging sign-in page offers Google after the release passes its readiness checks.

## Application releases

- A successful main push CI run publishes its exact commit to `ghcr.io/0-sayed/roznama` for Linux amd64. The publish job records the SHA and digest in its summary.
- The staging deploy uses the published digest and checks the image revision. It takes a verified snapshot if a database volume exists. It records last good after local readiness and an HTTPS response with the candidate commit as `revision`.
- If a migration or readiness probe fails, the controller restores the previous image digest. On a failed first release it stops web and keeps PostgreSQL. Read the staging state under `/opt/roznama-staging/state/`.
- After a failed recovery, leave the failed release record and archive in place. Review the incident and retry once the cause is fixed. The controller reconciles an unfinished attempt under the same deployment lock.
- The controller creates the migration container without starting it. It starts only that container ID and removes leftover migration containers before it changes web. Rollback, backup, and dispatch use local readiness during a DNS or TLS outage.

Use expand and contract for schema changes. Expand means that a migration adds compatible schema before the code uses it. Contract means that a later release removes obsolete schema. Keep the previous image working after each migration. For each migration-bearing PR, use the previous release digest against the migrated fixture database. Run representative reads, writes, and jobs. Record the digest and results in the PR.

For an incompatible migration, schedule a separate maintenance window. Pause timers and stop web and other writers before you take the recovery snapshot. Keep writes paused until you approve the cutover or restore. A pre-upgrade snapshot taken while web runs excludes later writes.

### Deferred

An attacker with both the staging SSH key and package write access can deploy another image. A future release will use `actions/attest-build-provenance`. The host will make sure that the digest, commit, and CI run match the trusted `main` workflow.

## Production approval

Create the `production` GitHub Environment with `main` as its only deployment branch. Require a review by the owner. Disable admin bypass if available. If the owner is the only reviewer, allow self-review so the owner can approve the separate job.

Keep production secrets empty until its host setup is approved. Production uses `/opt/roznama`, project `roznama`, and `127.0.0.1:3200`. Provision a separate SSH account with the forced `roznama-cd production` command, its own credentials, and its approved origin. Use the [production environment example](.env.example) for the host settings. Configure off-host backup before release.

The production workflow accepts the staging last-good SHA and digest. It reuses that image and requires the Environment review. The host rejects a tuple that differs from staging last good. If the owner approves using `roznamaksa.com` for production, move staging to a different verified HTTPS origin before the cutover.

## Backup and recovery

The backup job reads the active database from `DATABASE_URL`. `POSTGRES_DB` only names the database that PostgreSQL initializes for a fresh volume. The release controller reads the image digest from last good and supplies `ROZNAMA_IMAGE` to Compose.

Staging begins with `ROZNAMA_BACKUP_MODE=local`. Each archive is encrypted, checked with `pg_restore --list`, and signed. The job keeps 14 days of verified local copies. Local mode leaves recovery from VPS loss pending.

To enable B2, use a dedicated prefix and a root-owned rclone configuration at mode 0600. Set both `BACKUP_DESTINATION` and `BACKUP_RCLONE_CONFIG`. Set `ROZNAMA_BACKUP_MODE=off-host`. Run the backup job and make sure that the archived objects pass checksum verification. Restore a signed copy into a separate database. Record the private recovery key, signer fingerprint, and rclone credential in the owner vault.

For an approved recovery, pause the target timers. Preserve the active database and the failed attempt record. Read `preUpgrade` and `previousImage` in the release state. Give the restore tool the adjacent signature, a private recovery keyring, the pinned signer fingerprint, and the database user from the operator configuration.

For an established deployment, use the digest in `last-good.json`. If no release reached last good, select an approved digest from a trusted `main` CI run. Compare the digest and revision label with the CI record. Test its schema compatibility on the restored database before any cutover.

```bash
sudo bash -eu -c '
  umask 077
  cd /opt/roznama-staging
  if [[ -f state/last-good.json ]]; then
    image=$(jq -er .image state/last-good.json)
  else
    image=$1
  fi
  [[ $image =~ ^ghcr\.io/0-sayed/roznama@sha256:[a-f0-9]{64}$ ]]
  docker --context default image inspect "$image" >/dev/null
  export ROZNAMA_IMAGE="$image"
  export POSTGRES_USER=roznama_staging BACKUP_GPG_SIGNER="<approved-signer-fingerprint>"
  bash deploy/restore.sh --project roznama_staging --env-file /opt/roznama-staging/.env \
    --database roznama_restore_recovery --archive "<verified-archive-path>" --keyring "<operator-keyring>"
' _ '<approved-image-reference-for-first-release-only>'
```

Compare row counts and migration history. Test the compatible app digest against the restored database. For an approved cutover, change only `DATABASE_URL` and recreate web with that digest. Retain the original database. Make sure that readiness, sign-in, admin diagnostics, and backup pass before resuming timers.

## Source and delivery gates

The owner approved live source access on roznamaksa.com. The host uses the `/opt/roznama-staging` path and the `roznama_staging` project. Set `SOURCE_USER_AGENT` on that host. Pause dispatch during the operator's first `fetch --live --silent` load with the active digest. Make sure that both sources report success in `/admin` and that the silent load creates zero notification jobs.

After the silent load, scheduled fetch runs at 07:30 and 17:30 in Asia/Riyadh. The manual claim job runs every minute and fetches only for a queued request. Dispatch runs every 15 minutes, and backup runs daily at 02:15 in Asia/Riyadh.

Rerun bootstrap at the merged commit to install the timer units on the existing host. After the silent load passes, enable and start both source timers. The first healthy release on a fresh install activates only the dispatch and backup timers. A scheduled or manual fetch must finish within 12 minutes, because other jobs and releases wait at most 15 minutes for the deployment lock. Later releases restore the timers that were active before the release.

Set primary and secondary operations contacts. Report only the affected job, time, and failure code.

Before the pilot, send a mock forged header through Caddy and make sure that the upstream receives the peer IP. Use synthetic feed values and make sure that those values stay out of access and error logs. If the privacy gate fails, keep the calendar feed out of the pilot.

## Local rehearsal

Use the local Docker engine and the existing `roznama:t000` and `postgres:17-alpine` images. Install Caddy, GnuPG, and jq on the local tool path before the rehearsal. Build the app and packaged jobs locally.

```bash
pnpm build
bash tests/ops/rehearse-t009.sh
```

The script stops below 1 GiB free. It uses separate projects, a local Caddy certificate, and fixture credentials. It removes the rehearsal images and volumes. Read the sanitized evidence under `/tmp/roznama-t009-evidence/`.

Use `bash tests/ops/rehearse-t009.sh --local-release` to rehearse release recovery with a loopback HTTPS fixture. The full rehearsal uses Caddy.

## Owner iPhone checklist

Use approved HTTPS staging, a synthetic account, and a fixture event. Record device model, iOS and Safari versions, result, and sanitized screenshot per applicable step.

1. Open Safari with no installed app. Sign in and verify install guidance, email choice, and calendar entry. Record zero operating-system prompts.
2. Use Safari Share to add Roznama to the Home Screen. Open the icon and sign in if needed. Record zero prompts before tapping «اسمح بالإشعارات».
3. Tap the permission button once and allow notifications. Check that the push choice persists. Repeat from a fresh state and deny permission. Check that email and calendar stay available.
4. On iOS 18.4 or later, move the app to the background. Send one eligible fixture change and verify one declarative notification. Tap it and record the exact fixture event that opens. If iOS 16.4–18.3 is available, repeat for service-worker push and record the version.
5. With the calendar open, send a separate eligible fixture change. Verify that the Arabic banner and system notification open the same event. Retry dispatch and record zero duplicates. Verify the same trusted link in staging email. Turn delivery off and verify that a later fixture change sends nothing.
6. Keep the staging feed secret stable. Test proxy privacy with synthetic values. From Settings, tap the Apple Calendar action and accept the subscription. Compare selected events and all-day dates. If the handoff fails, try the HTTPS link in Calendars → Add Calendar → Add Subscription Calendar.
7. Change an event choice and wait for Apple Calendar to refresh. Rotate the feed link. Record old-link HTTP 404 and replacement subscription success. Remove the test subscription. Apple Calendar can retain events that it already downloaded. If simple subscription or safe proxy logging fails, keep the feed out of the pilot and record the D13 decision.
8. Record pass, fail, or pending. Redact email addresses, endpoints, keys, OTPs, sessions, and feed links.

Device checklist sources [T004 PR #7](https://github.com/0-sayed/roznama/pull/7), [T005 PR #9](https://github.com/0-sayed/roznama/pull/9).
