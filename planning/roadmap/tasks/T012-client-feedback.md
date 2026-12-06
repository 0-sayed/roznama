# T012 Client feedback

## Goal

Apply the second round of calendar, installation, and appearance feedback.

## Scope (in)

- Keep the calendar page name accessible and hide its visible heading.
- Rename the upcoming range and add a shareable source filter to the calendar.
- Use «روزنامة الأنظمة» as the installed app name.
- Restore the device theme choice with the client light palette and dark by default.

## Exclusions

Deployment, source ingestion, email design, and changes to the phone preview images.

## Requirement IDs

R1, R8–R11, R13, R31. D26 records the owner feedback.

## Sources

[Owner decisions](../../context/decisions.md), [design system](../../context/design/design-system.md), and the client HTML supplied with T011.

## Ownership

Own the calendar view and source filter, install naming, and device appearance.

## Acceptance evidence

Run validation, license, integration, and full browser checks. Review calendar captures at 320, 390, and 1280px in both themes, the light landing, and the Settings theme choice. Run the Impeccable detector on the changed UI.

Results on 2026-12-06. Validation passed 209 unit tests. The license check and production build passed. Integration passed 90 tests. The browser suite passed 186 tests with 34 skipped across Chromium and WebKit, with zero retries.

The 14 reviewed `t012-*.png` captures show the filtered list and month in both themes, the light landing, and the Settings appearance choice. Impeccable reported one existing side-border warning on the selected choice rows.

## Blockers

None.

## Done definition

Record the local results and evidence. Tick T012, set its diagram class to `done`, and run the roadmap check.
