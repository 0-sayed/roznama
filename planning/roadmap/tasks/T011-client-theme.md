# T011 Client theme and gazette recovery

## Goal

Apply the client visual identity and restore category-filtered Umm Al-Qura results.

## Scope (in)

- Apply the green dark palette to the app, brand assets, and sign-in email. Remove the device theme preference.
- Use «روزنامة الأنظمة السعودية» and «أنشئ روزنامتي». Animate real fixture screens in the landing hero.
- Parse the live gazette detail format and reprocess retained rows with the old parser.

## Exclusions

Deployment, live portal requests during development, and changes to source retention rules.

## Requirement IDs

R1, R6, R8, R11, R16–R18, R31, R32. D2 and D3 govern source evidence.

## Sources

[Owner decisions](../../context/decisions.md), [design system](../../context/design/design-system.md), and the supplied client HTML and gazette samples.

## Ownership

Own the app theme, brand, landing preview, email presentation, and Umm Al-Qura parser.

## Acceptance evidence

Run local validation, integration, and browser checks. Review the phone, desktop, calendar, Settings, sign-in, and email evidence. Cover the live markup and parser upgrade with offline fixtures.

Results on 2026-12-06: `pnpm validate` passed with 201 unit tests, `pnpm licenses:check` passed, integration passed 87 tests, and the full browser suite passed 181 tests with 33 skipped on chromium-desktop and iphone-webkit. The T010 evidence spec passed 4 tests. The Umm Al-Qura parser tests pass against trimmed fixtures from the live feed and detail page. Production confirms the gazette recovery after deploy with one fetch run. Gmail rendering of the email is checked by the owner after deploy.

## Blockers

None.

## Done definition

Record verification and evidence with the implementation.
