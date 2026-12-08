# T013 Admin user insights

## Goal

Show the owner aggregate user insights on `/admin`, including users per country on a map.

## Scope (in)

- Store an ISO country code on each user, derived from the session IP at sign-in with the bundled DB-IP Lite country database.
- Fall back to the latest session IP for users without a stored code.
- Add a users section to `/admin` with totals, new and active users, a country map and table, weekly signups, sign-in method, reminder channel, push devices, and calendar subscriptions.
- Disclose the country code in the privacy page and record D28.

## Exclusions

Third-party analytics, visitor tracking, per-user drill-down, and city-level location.

## Requirement IDs

D28 records the owner request.

## Sources

[Owner decisions](../../context/decisions.md) and the [security context](../../context/technical/security.md).

## Ownership

Own the country lookup, the user country column, and the admin users section.

## Acceptance evidence

Run validation, the license check, the affected integration tests, and the admin browser tests. Review the users section at 390 and 1280px in both themes.

Results on 2026-12-08. Validation passed 215 unit tests and the production build. The license check passed. Seven affected integration files passed 18 tests. The admin, sign-in, and legal browser specs passed 32 tests across Chromium and WebKit. The users section was reviewed at 390 and 1280px in both themes.

## Blockers

None.

## Done definition

Record the local results. Tick T013, set its diagram class to `done`, and run the roadmap check.
