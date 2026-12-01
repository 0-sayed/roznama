# T006 — Admin and pilot operations

## Goal

Operate and recover the private pilot from documented jobs, source health, and tested backups.

## Scope (in)

- Build protected `/admin` using the separate admin allowlist. Show source attempts and successes, partial or malformed data, date warnings, taxonomy drift, missed jobs, dispatch and delivery failures, and backup status. Use T002's manual request action for normal or silent runs. Keep diagnostics free of secrets and personal delivery data.
- Package the VPS deployment, migrations, canonical HTTPS origin, Google callback, SMTP sender, stable VAPID keys, and the admin allowlist. Use the single T000 image for web and jobs. Keep PostgreSQL private.
- Schedule fetch at 07:30 and 17:30 Riyadh time and dispatch every 15 minutes. Add a cron tick to claim manual requests. The tick makes no portal requests without a claim. Schedule encrypted daily PostgreSQL backups with 14-day retention and an off-host copy.
- Write the handover with staging and production steps, silent first load, rollback, restore, owners, alert contact, and secret recovery locations. Stage the prior tasks with fixtures before any live pilot checks.

## Exclusions

Changes to other projects on the VPS or to Caddy sites other than Roznama's, and tests that call live portals. Allow only authorized operational reachability and sync checks on the VPS.

## Requirement IDs

R25, R26.

## Sources <!-- links into context/, never copied text -->

[Requirements](../../context/business/requirements.md#fetch-comparison-and-delivery), [infrastructure](../../context/technical/infrastructure.md), [architecture](../../context/technical/architecture.md), [security](../../context/technical/security.md), [open decisions](../../context/decisions.md#open-questions).

## Ownership <!-- files/modules this task owns and must not touch -->

Own the admin UI, deploy and cron files, backup and restore scripts, and operator runbook. Consume the existing process image, admin guard, source and delivery health, and manual action. Keep portal rules, account behavior, and transport logic in their owning modules.

## Acceptance evidence

- Run `pnpm validate`, `pnpm test:integration`, and `pnpm test:e2e`. Use fixture-only portal tests and a local PostgreSQL instance. Prove admin denial, authorized manual fetch, stale source and missed-job indicators, and sanitized delivery diagnostics. Capture admin states at 1440 and 390 px in Arabic RTL.
- Start the release on staging. Check cron against a Riyadh clock, run a silent first load, and exercise a deadline revision with fixtures. Restore a daily encrypted dump to a separate database. Prove retention and the off-host copy.
- Run Playwright iPhone WebKit against the release. Before pilot go-live, record authorized VPS egress, the HTTPS and OAuth callback, SMTP delivery, and the owner's iPhone Home Screen push, email, and event link results. If D13 is enabled, check the Apple Calendar handoff on that device.

## Blockers

- The owner buys the domain later (D18). Caddy, HTTPS, and the Google callback need it before production deployment. Build and test everything else first.
- Launch follows T006 completion (D18). Record host and owner-device evidence before go-live.

## Done definition

Admin, staging jobs, and backup restore pass. Record the handover and unresolved launch gates in the PR. Tick T006, change its Mermaid class to `done`, and run the roadmap check. Launch remains an owner decision.
