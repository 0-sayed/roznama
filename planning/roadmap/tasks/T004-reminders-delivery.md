# T004 — Reminders and delivery

## Goal

Send eligible reminders and verified deadline changes through the user's selected channel.

## Scope (in)

- Build the notification setup step. Use the D11 iPhone hint and ask for permission only after an explicit tap in the installed iPhone PWA. Offer email and allow entry without push. Store each subscription under the signed-in account.
- Plan work for known dates and matching saved choices. Show future reminder cards and detail lead times through T003's read seam. Reconcile on preference and date changes. Advance from committed source revisions, retain the old deadline, and replace superseded pending work before dispatch. Keep silent backfills free of change notifications.
- Implement the 15-minute dispatcher and documented deduplication key. Coordinate eligibility, current version, and claims with source revisions and account changes. Expire stale work and bound retries. Record each provider attempt and retire terminal push endpoints.
- Send push and email with an authorized event link. Use Declarative Web Push with a service-worker fallback and a same-target foreground banner. Apply the push endpoint and secret rules in the security notes. Expose a test notification action and dispatch health for later screens.

## Exclusions

The settings screen, source fetching, production cron wiring, and device labs. Leave rollout and the owner's physical iPhone run to T006.

## Requirement IDs

R7, R19, R21, R22, R23, R24.

## Sources <!-- links into context/, never copied text -->

[Requirements](../../context/business/requirements.md#fetch-comparison-and-delivery), [decisions](../../context/decisions.md#open-questions), [architecture](../../context/technical/architecture.md), [security](../../context/technical/security.md), [screen inventory](../../context/design/inventory.json), [copy](../../context/design/copy-deck.json).

## Ownership <!-- files/modules this task owns and must not touch -->

Own notification setup, the worker's delivery behavior, subscriptions, planners, delivery records, transport adapters, and `job:dispatch`. Integrate through T001 preference writes, T002 revision facts, and T003 event links and read seams.

## Acceptance evidence

- Run `pnpm validate` and `pnpm test:integration` against a test database, fake clock, and local push and SMTP fixtures. Cover preferences, schedule version changes, silent backfill, overlap, retry bounds, expiry, deduplication, provider acceptance, and retirement on 404 or 410.
- Use iPhone WebKit to exercise install guidance, the tap gate, allow, deny, email, off, and notification links. Simulate device permission and providers in automation. Capture setup and foreground banner at 1440 and 390 px in Arabic RTL. Give T006 the physical iPhone steps.
- Run the packaged dispatcher against fixtures. Show that a deadline revision cancels stale pending reminders and schedules new ones. Show that an affected user receives only the permitted change notice.

## Blockers

None. D20 sets the immediate notices and bundling. D21 sets 09:00 Asia/Riyadh send times and the meaning of «24 ساعة».

## Done definition

Eligible work reaches the selected fixture transport. Stale work and disallowed notices stay unsent. Attach evidence and the device checklist to the PR. Tick T004, change its Mermaid class to `done`, and run the roadmap check.
