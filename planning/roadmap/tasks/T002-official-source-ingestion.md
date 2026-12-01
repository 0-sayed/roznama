# T002 — Official source ingestion

## Goal

Turn the two official sources into verified, dated events and reliable source run records.

## Scope (in)

- Implement the UQN RSS-first, detail, and widget 77 adapters and the Istitlaa Arabic and English GET adapters. Use the shared taxonomy. Follow bounded pagination and polling, D2 traffic limits, and the publisher content retention rules.
- Preserve source date strings. Normalize Gregorian calendar days and corroborate UQN legal effect with the governing clause. Retain publication when legal effect is unknown. Join consultation dates by stable ID, with guarded conversion when needed. Preserve date-only precision and use Riyadh day arithmetic.
- Store verified items, dated events, changes, and per-source run history. Detect changes and reopenings by stable ID. Retain both deadline dates and update the schedule version atomically. Recover under retry and overlap. Keep last good data and freshness on incomplete runs and record warnings.
- Expose `job:fetch` for the two D8 cron times. Add a protected manual request action using T001's admin guard. Store requests in PostgreSQL for the same job runner to claim without fetching from the web request. Share one per-source lock with scheduled work. Support explicit silent backfills and mark their revisions so delivery can suppress notices.

## Exclusions

Production cron and admin UI, browser-driven fetching, legal text storage, notification delivery, and user-facing event layouts. Leave delivery planning for T004.

## Requirement IDs

R16, R17, R18, R20, R27, R28, R29, R30, R33.

## Sources <!-- links into context/, never copied text -->

[Source contracts](../../context/business/sources.md), [requirements](../../context/business/requirements.md#fetch-comparison-and-delivery), [decisions](../../context/decisions.md), [architecture](../../context/technical/architecture.md), [infrastructure](../../context/technical/infrastructure.md).

## Ownership <!-- files/modules this task owns and must not touch -->

Own source adapters, date conversion and Riyadh arithmetic, ingest transactions, source and event tables, revision records, run history, and the manual request action. Consume the taxonomy and admin guard from T001. Expose stored events, source health, and committed revision facts to later tasks.

## Acceptance evidence

- Run `pnpm validate` and `pnpm test:integration` with blocked network and local portal fixtures derived from documented payload shapes. Test pagination, drift, malformed and partial runs, source isolation, blocked access, and unexpected empties.
- Cover UQN publication and corroborated effect, including interval, effect on publication, disagreement, and PDF-only cases. Verify Arabic and English joins, a reopened consultation, and valid and invalid Umm Al-Qura dates around a Hijri month boundary. Freeze the clock and test Riyadh midnight.
- Run `pnpm job:fetch --silent` against fixtures and a test database. Prove a backfill records revisions without publishing notification work. Overlap scheduled and manual runs, reject unauthorized manual requests, and show stable counts, versions, and last-success times across retries.

## Blockers

None. D19 settles date conflicts: keep the unknown state, show the clause and the labeled portal date, send no effective-date reminders, and log a warning.

## Done definition

Only verified dates yield events. Source failures remain visible and preserve the last good data. Attach fixture and transaction evidence to the PR. Tick T002, change its Mermaid class to `done`, and run the roadmap check.
