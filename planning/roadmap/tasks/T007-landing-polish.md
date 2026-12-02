# T007 — Landing page and design polish

## Goal

Ship the approved Arabic landing page and polish the existing screens for the pilot.

## Scope (in)

- Show the approved landing page at `/` and send signed-in visitors to `/calendar` with a private, non-cacheable redirect.
- Add the approved landing copy and metadata, the one-time deletion notice, and a distinct destructive confirmation.
- Apply A01–A09 across the landing, onboarding, calendar, settings, and admin.

## Exclusions

Deployment, domain purchase, public indexing, sitemap registration, support and legal links, new sources, delivery changes, and calendar controls deferred by D12.

## Requirement IDs

R1, R4, R7, R9–R11, R13, R15, R25, R31, R32. The owner decisions of 2026-12-02 supply the landing and destructive style requirements.

## Sources

[Requirements](../../context/business/requirements.md), [decisions](../../context/decisions.md), [copy deck](../../context/design/copy-deck.json), [design system](../../context/design/design-system.md), [prototype](../../context/sources/inputs/prototype.html), and the approved T007 proposal and critique from 2026-12-02.

## Ownership

Own the landing, route metadata, affected presentation and test files, and design records. Use the existing auth, data, portal, and reminder contracts.

## Acceptance evidence

- Chromium at 1440 × 900 and iPhone WebKit at 390 × 844 passed 97 fixture tests per theme. Another 22 focused tests passed per theme after the audit fixes.
- The browser tests covered keyboard focus, the private redirect, noindex, deletion contrast and the one-time deletion notice.
- Local validation passed with 152 unit tests and an app build. The dedicated test database passed 83 integration tests.
- The evidence includes 106 screenshots and 48 live Impeccable scans. The landing had no final findings. The report records existing panel and placeholder findings.

Artifacts are under `/tmp/roznama-t007-evidence/`.

## Blockers

None. Domain and indexing are later release decisions.

## Done definition

Pass local validation and record the acceptance evidence. Tick T007, set its diagram class to `done`, and run the roadmap check again.
