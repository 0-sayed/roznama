# Roznama operations

## Launch gates

| Gate                                   | Owner                                    | Evidence required to proceed                                                                                   | State   |
| -------------------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------- |
| Domain, DNS, and HTTPS (D18)           | Product owner and DNS operator           | Approved canonical origin, resolving DNS, and valid certificate                                                | Pending |
| VPS staging and production (D7)        | VPS operator with product owner approval | Separate approval for each release and a scope audit of the shared Caddy configuration                         | Pending |
| Google OAuth                           | Product owner and OAuth administrator    | Separate clients per environment and exact callback `<origin>/api/auth/callback/google`                        | Pending |
| SMTP                                   | Product owner and mail administrator     | Verified sender and one authorized staging delivery with the expected event link                               | Pending |
| VAPID keys                             | Product owner and VPS operator           | Stable production key pair in the owner vault and one staging device delivery                                  | Pending |
| Backups and alerts                     | Product owner and backup operator        | Dedicated off-host prefix, verified encrypted copy, separate restore, and named primary and secondary contacts | Pending |
| Live source access and first load (D8) | Product owner and source operator        | Approved portal access, honest source user agent, and success for both sources during the silent load          | Pending |
| iPhone and Apple Calendar (D13, D17)   | Product owner and device tester          | Applicable physical-device results from the checklist below                                                    | Pending |

## Local rehearsal

Use the local Docker engine and the existing app runtime and PostgreSQL 17 images. From the checkout root, put Caddy, GnuPG, rclone, jq, and Node on the tool path.

```sh
export npm_config_store_dir=/media/Extra_13GB/.pnpm-store
df -h / /home /media/Extra_13GB
bash tests/ops/rehearse-t006.sh
```

Stop if any checked mount has less than 1 GiB free. The script uses projects `roznama_t006_rehearsal` and `roznama_t006_rehearsal_fail` and ports 13200, 13201, and 13443. It uses fixture transport, a synthetic encryption key, and a local backup destination. It verifies timer units without installing them. Read the evidence in `/tmp/roznama-t006-evidence/`.

## Approved staging

1. Record staging approval and the independent staging HTTPS origin.
2. Use `/opt/roznama-staging`, Compose project `roznama_staging`, and a free loopback port such as 13210.
3. Use database `roznama_staging`, a project-scoped volume, and an independent backup status directory.
4. Give staging its own provider credentials, stable feed secret, and off-host prefix.
5. Use the release commands below with the staging project, paths, and loopback port. Add only the staging site to Caddy. Replace both placeholders in the site snippet with the staging domain and its `ROZNAMA_BIND_PORT`.
6. Populate staging with approved fixtures. Start jobs manually for authorized staging delivery tests.
7. Record readiness, admin access, proxy privacy, backup, restore, and device results. Obtain separate approval before production.

## Approved production

1. Record production approval. Check free disk space, port 3200, Docker context, and the shared Caddy configuration.
2. Stage the release under `/opt/roznama`. Set `ROZNAMA_IMAGE` to the approved digest and keep the previous compatible digest.
3. Copy `deploy/.env.example` to `/opt/roznama/.env` with mode 0600. Fill it through the secret manager.
4. Set identical HTTPS values for `APP_ORIGIN` and `BETTER_AUTH_URL`. Set `TZ=Asia/Riyadh` and `ROZNAMA_BIND_PORT=3200`.
5. Keep PostgreSQL private on the project network. Use verified admin addresses from the owner.
6. Create the backup status directory as `root:1000` with mode 2750. Set `BACKUP_STATUS_PATH=/run/roznama/backup/status.json`.
7. Before each upgrade or schema migration of an existing database, stop the four Roznama timers. Wait for active jobs to exit. Load the backup configuration from the owner vault into the operator environment. Take a fresh snapshot and record its verified archive name with the previous digest. If the snapshot fails, keep the timers paused and stop the upgrade.

```sh
cd /opt/roznama
bash deploy/backup.sh --snapshot
```

8. Start PostgreSQL and apply the migration. If the migration succeeds, start web.

```sh
cd /opt/roznama
dc() { docker compose --project-name roznama --env-file /opt/roznama/.env -f /opt/roznama/deploy/compose.yml "$@"; }
dc up -d --wait postgres &&
  dc run --rm -T --no-deps migrate &&
  dc up -d --wait --no-deps web &&
  curl --fail --silent http://127.0.0.1:3200/api/health
```

9. Replace `__ROZNAMA_DOMAIN__` with the approved domain and `__ROZNAMA_BIND_PORT__` with 3200. Add or replace only the Roznama block in `/opt/caddy/Caddyfile`.
10. Validate the shared Caddyfile from its existing service with the normal mounts and plugins. Review the diff before reloading through that service.
11. Verify HTTPS and security headers. Send a synthetic forged header and confirm that the upstream receives the peer client IP.
12. Require runtime debug logging to be disabled. Verify that synthetic feed path and query values stay out of access and error logs. If this gate fails, leave `CALENDAR_FEED_SECRET` empty before starting the pilot.
13. After approval for live portal access, run the silent first load with delivery timers paused.

```sh
dc run --rm -T --no-deps fetch --live --silent
```

14. In `/admin`, verify both source successes and review warnings. Confirm zero notification jobs from the silent first load.
15. On the approved production host, install the four unit pairs from `deploy/systemd/`. Run `systemctl daemon-reload` and enable the four Roznama timers.

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now roznama-fetch.timer roznama-dispatch.timer roznama-manual-fetch.timer roznama-backup.timer
systemctl list-timers 'roznama-*'
```

16. Keep the host in `Europe/Berlin`. Record the next runs.
17. Record readiness, admin diagnostics, and the active image digest after the first scheduled runs.

Fetch runs at 07:30 and 17:30 Riyadh time. A scheduled fetch waits up to 60 seconds for a busy source lock. It respects the original slot and the portal request interval. Dispatch runs every 15 minutes. Claim runs every minute and contacts a portal only after it acquires a pending request. Backup runs at 02:15 Riyadh time.

Compose gates web, fetch, and dispatch on the migration service. The packaged fetch and dispatch jobs also check the active database for the release's migration entries. The timers skip Compose dependencies so that a timer never applies an upgrade.

## Backup, restore, and incidents

The backup job reads the active database from the same `DATABASE_URL` as web and jobs. Set the URL to the private `postgres` service and one plain database identifier. Omit query parameters and fragments. `POSTGRES_DB` only initializes the PostgreSQL volume.

Each run creates a timestamped encrypted PostgreSQL archive. The job decrypts the stream and checks its listing with `pg_restore --list`. It signs the ciphertext and verifies the off-host copies of the archive and its `.sig` file. Only then can it prune managed files beyond the 14-day Riyadh retention window. If a newer unverified archive exists, the job leaves expired copies in place.

Use a dedicated rclone prefix and a root-owned archive directory. Restrict `BACKUP_GPG_HOME` to the backup operator. Provision GnuPG keys for unattended backup verification and signing. Set `BACKUP_GPG_SIGNER` to the approved primary signing fingerprint for this environment. Keep the required private keys in the owner’s encrypted vault outside the VPS.

Record vault references in the private handover. Store the database, Better Auth, OAuth, SMTP, VAPID, feed, rclone, and recovery credentials in the owner’s vault.

The operator checks `/admin` after scheduled fetches and the daily backup. Assign primary and secondary operations contacts before launch. If fetch is overdue, dispatch fails, or backup status is failed or unavailable, page the primary through the approved channel. If the primary cannot respond, page the secondary. Record the job, time, and sanitized failure code.

For recovery, stop all four Roznama timers and wait for active jobs to exit. Preserve the database and encrypted archive. If the previous image supports the current schema, pin its known-good digest and recreate web. Verify readiness and admin diagnostics before resuming timers.

If the schema prevents image rollback, approve a recovery window. Retrieve the recorded `pre-upgrade` archive and its adjacent `.sig` file. Open a private operator keyring with the recovery key and the approved signer’s public key. Export the pinned `BACKUP_GPG_SIGNER` and `POSTGRES_USER` from the operator configuration. Allow disk space for a private ciphertext copy. Use a new `roznama_restore_*` database. The automated restore requires a valid signature from the pinned signer. Create a fresh signed snapshot before cutover.

```sh
bash deploy/restore.sh --project roznama --env-file /opt/roznama/.env \
  --database roznama_restore_recovery --archive "$ENCRYPTED_ARCHIVE" --keyring "$OPERATOR_KEYRING"
```

Compare counts and migration history. Test the chosen app digest against the restored database. In the approved window, set `DATABASE_URL` in the deployment environment to the restored database, then recreate web with the compatible image. Keep `POSTGRES_DB` at its current initialization value. Verify readiness, sign-in, admin diagnostics, and a new verified backup of the active database. Retain the original database. Resume timers after the operator approves recovery.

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
