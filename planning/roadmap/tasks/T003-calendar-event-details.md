# T003 — Calendar and event details

## Goal

Let a signed-in user find a relevant date and follow it to the official record.

## Scope (in)

- Read stored events against saved choices. Build the upcoming and recent lists and Gregorian month grid with Hijri days. Share ordering and date labels across views. Render the selected day's agenda and show real source freshness.
- Build full, tab, and selected-day empty states. Keep sync failure distinct. Link the widen action to the shared builder.
- Build authorized event details and a stable link for cards and notifications. Show both calendars, classification, legal evidence or consultation window, and the disclaimer. Use the endpoint's verified participation state for the consultation action.
- Build the calendar presentation for reminder cards, lead times, and changed deadlines. Give T004 a read seam for real reminder cards and applicable lead times. Apply accessibility and RTL behavior to the calendar and shared UI.

## Exclusions

Reminder scheduling and dispatch, settings, portal calls, and D12 deferred controls. Keep fixture data out of product paths.

## Requirement IDs

R8, R9, R10, R11, R12, R31, R32.

## Sources <!-- links into context/, never copied text -->

[Requirements](../../context/business/requirements.md#screens), [decisions](../../context/decisions.md), [design system](../../context/design/design-system.md), [screen inventory](../../context/design/inventory.json), [copy](../../context/design/copy-deck.json), [prototype](../../context/sources/inputs/prototype.html).

## Ownership <!-- files/modules this task owns and must not touch -->

Own calendar routes, filtered PostgreSQL reads, card and detail UI, and view accessibility. Export filtered event reads for the feed. Reuse T001 forms and T002 date and source contracts. Leave dispatch and preference mutations to their owners.

## Acceptance evidence

- Run `pnpm validate`, `pnpm test:integration`, and `pnpm test:e2e`. Seed known dates and source health in the test database. Block portal requests.
- Test both lists and day views with same-day ties, the 30-day boundary, device time zones, current and other months, unknown effect, empty states, stale sync, and closed and open consultation CTAs. Test direct links and unauthorized event access.
- In Chromium and iPhone WebKit, exercise list, month, detail and widen flows, keyboard focus, and reduced motion. Capture the lists, month grid, detail, and empty states at 1440 and 390 px in Arabic RTL.

## Blockers

None.

## Done definition

The calendar reads only from PostgreSQL and opens the correct official record. Attach test and screenshot evidence to the PR. Tick T003, change its Mermaid class to `done`, and run the roadmap check.
