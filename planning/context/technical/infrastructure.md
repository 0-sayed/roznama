# Infrastructure

Host on the owner's VPS under the D7 layout: a `roznama` Compose project behind the shared host Caddy. Use one canonical HTTPS origin for the app, OAuth callback, manifest, worker, and event links.

## Configuration

These environment variable names define a working deployment convention.

| Variables | Purpose |
| --- | --- |
| `APP_ORIGIN`, `TZ` | Canonical HTTPS origin and process time zone. Use `Asia/Riyadh` for source and reminder scheduling. |
| `DATABASE_URL` | Private PostgreSQL connection for the app and jobs. |
| `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET` | Canonical auth origin and secret. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth credentials. Register the same-origin callback. |
| `ADMIN_EMAIL_ALLOWLIST` | Normalized email list for `/admin`. Signup is open under D16. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | Relay for email codes and reminders. Use TLS and a verified sender. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Stable Web Push sender key pair and contact URI. |
| `CALENDAR_FEED_SECRET` | Signing key for subscription URLs when the D13 feed is enabled. |
| `SOURCE_USER_AGENT` | Honest fetch identity and contact. |
| `BACKUP_DESTINATION` | Off-host backup location. Keep its write credentials in the VPS backup job's secret store. |

## Operations

- Keep PostgreSQL on a private network. Route user traffic through the HTTPS proxy. Apply Drizzle migrations before serving the matching app release.
- Have host cron start the source job at 07:30 and 17:30 Asia/Riyadh and the reminder job every 15 minutes. Use the same configuration as the app. Database locks also cover manual runs and overlaps.
- Create an encrypted off-host copy of the daily database dump. Retain backups for 14 days. Log backup failures and test restore into a separate database before handover.
- Protect `/admin`. Show per-source freshness, fetch and parsing failures, date evidence warnings, delivery failures, and the last successful dispatch and backup where available. The manual fetch respects the source lock and the normal or silent mode of the job.
- Configure SPF, DKIM, and DMARC for the SMTP sender. Test sign-in codes and reminder email through the relay. Keep VAPID keys stable across releases and record their recovery location without exposing the private key.

## Deployment and handover

1. Use the D7 host layout and check that the app port is still free. Verify HTTPS access to both portal routes from the production egress.
2. Set DNS, TLS, Google callback, SMTP, environment secrets, and initial pilot and admin access. Apply migrations and establish backups.
3. Run a silent first load. Check source counts, stable IDs, unknown legal dates, and source freshness in `/admin`.
4. Verify cron in Riyadh time, a reminder and deadline revision, and email, push, and event links. Cover browser flows in Playwright WebKit on Linux and have the owner try the Home Screen flow once on his iPhone.
5. Verify the backup restore and record the rollback procedure, hosting and service owners, alert contact, and secret recovery locations.

Evidence: [D2, D6–D11, and D16](../decisions.md). Environment variable names and checklist details are implementation choices.
