# T008 Landing page, checkbox contrast, and device theme

## Goal

Show a sample Roznama calendar before sign-in. Improve unchecked choice contrast. Let each device use System, Light, or Dark.

## Scope (in)

- Redesign the signed-out landing with a fixed calendar preview, revised copy, and light and dark layouts.
- Improve the shared unchecked choice border on onboarding and settings.
- Add a device theme control in the landing and app headers and in Settings. Apply the cookie choice before the page paints.

## Exclusions

Deployment, indexing, new integrations, and changes to auth, source ingestion, delivery, or signed-in calendar features.

## Requirement IDs

R1, R2, R3, R7–R9, R11, R13–R15, and D11. The T008 owner direction supplies the new landing and contrast details.

## Sources

Astra’s «الجاية», Neon’s Direction A, and the light-mode audit. [Requirements](../../context/business/requirements.md), [decisions](../../context/decisions.md), [design system](../../context/design/design-system.md), and [copy deck](../../context/design/copy-deck.json).

## Ownership

Own the landing, shared calendar presentation, checkbox CSS, and affected tests. Use the current session, settings, and calendar contracts.

## Theme rendering

The root layout reads the theme cookie on each request. The first HTML response includes the chosen theme and browser color settings before paint, even with JavaScript off.

This makes `/build`, `/reminders`, and the 404 page render on each request. Next.js renders only `/manifest.webmanifest` and `/_global-error` at build time. The app build makes sure that this list stays as documented.

## Acceptance evidence

- Local validation passed with 154 unit tests. The 84 integration tests and the separate app build also passed.
- Playwright passed 129 tests. The 13 existing skips covered device-specific cases and optional evidence.
- The landing passed in light and dark on Chromium at 1440 × 900 and iPhone WebKit at 390 × 844.
- On both choice routes, ordinary and select-all borders measured 5.88:1 and 5.33:1 in light mode. They measured 7.87:1 and 7.02:1 in dark mode.
- Impeccable 0.1.34 found zero issues on the live local landing in each theme. The evidence run captured 16 screenshots.

Artifacts are under `/tmp/roznama-t008-evidence/`.

### Theme switch verification

- Validation passed with 167 unit tests. All 85 integration tests passed, and the app build reported two prerendered routes.
- Playwright passed 141 tests with 17 existing skips. Chromium and WebKit passed Back and Forward and both theme overrides with JavaScript disabled.
- Impeccable 0.1.34 found zero issues on the live landing in forced light and forced dark.

## Blockers

None.

## Done definition

Pass the local checks and review the evidence. Tick T008 and set its diagram class to `done`. Pass the roadmap check again.
