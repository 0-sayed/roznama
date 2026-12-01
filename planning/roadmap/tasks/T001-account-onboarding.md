# T001 — Account onboarding and choices

## Goal

Let users build a calendar before sign-in and load the same choices after sign-in on another device.

## Scope (in)

- Build home, category and sector selection, all 16 help sheets, lead time choices, and the Google and email-code sign-in screens. Use the prototype copy and D11 setup hint. Share builder and reminder fields with future settings edits.
- Define one canonical category and sector registry for both the builder and ingestion. Apply the production taxonomy, defaults, all-selection rules, and minimum selections.
- Keep the draft through the sign-in flow. Save it once on success. Load existing account choices when signing in without a draft. Default the channel to off for new accounts.
- Use Better Auth, Google OAuth, and hashed six-digit codes. Apply expiry, attempt limits, request throttling, generic responses, verified email, server-side sessions, and same-origin returns.
- Define account ownership checks and the separate admin allowlist guard for later routes.

## Exclusions

Source jobs, calendar reads, push permission, delivery, settings screens, and account deletion.

## Requirement IDs

R1, R2, R3, R4, R5, R6.

## Sources <!-- links into context/, never copied text -->

[Requirements](../../context/business/requirements.md#screens), [decisions](../../context/decisions.md), [taxonomy](../../context/business/sources.md), [security](../../context/technical/security.md), [screen inventory](../../context/design/inventory.json), [copy](../../context/design/copy-deck.json), [prototype](../../context/sources/inputs/prototype.html).

## Ownership <!-- files/modules this task owns and must not touch -->

Own onboarding routes, shared form components, taxonomy registry, Better Auth schema, preference storage and writes, and the admin guard. Define migration and function entrypoints for later consumers. Leave source storage and calendar screens to their owners.

## Acceptance evidence

- Run `pnpm validate`, `pnpm test:integration`, and `pnpm test:e2e`. Use test OAuth and SMTP fixtures and a separate PostgreSQL test database.
- Cover the 10 categories, 19 sectors, all 16 help entries, required selections, and multiple or zero lead times. Test expired and reused codes, the three-attempt limit, and denied pilot and admin access.
- Test draft save and a second browser session. In iPhone WebKit, cover Google redirect and return, email change, code entry, and focus and back navigation. Capture home, builder, help, reminders, and sign-in at 1440 and 390 px in Arabic RTL. Show LTR email and code inputs.

## Blockers

None. D16 makes signup open. Rate-limit OTP requests per email address and per IP address for both sign-in paths.

## Done definition

Both sign-in flows preserve valid choices and enforce pilot access. Attach test and screenshot evidence to the PR. Tick T001, change its Mermaid class to `done`, and run the roadmap check.
