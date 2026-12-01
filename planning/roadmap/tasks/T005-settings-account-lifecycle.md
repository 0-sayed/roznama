# T005 — Settings and account lifecycle

## Goal

Let a user edit, subscribe to, or delete the calendar from the account settings.

## Scope (in)

- Build settings with shared selection and reminder forms. Apply edits at save to calendar reads and pending work. Show the email and channel. Use T004's channel and push test actions.
- Build the optional signed, revocable ICS feed with stable event UIDs and all-day dates. Reuse account event filters. Provide Apple Calendar, copy link, and rotation actions. Keep feed URLs out of logs.
- Build confirmation and account deletion. Remove choices and auth data, revoke sessions and feed access, unlink push subscriptions, and cancel pending work. Delete or anonymize personal delivery data. Return to home.

## Exclusions

Extra date filters, paid subscriptions, external calendar writes, and production rollout.

## Requirement IDs

R13, R14, R15.

## Sources <!-- links into context/, never copied text -->

[Requirements](../../context/business/requirements.md#screens), [decisions](../../context/decisions.md), [architecture](../../context/technical/architecture.md), [security](../../context/technical/security.md), [screen inventory](../../context/design/inventory.json), [copy](../../context/design/copy-deck.json).

## Ownership <!-- files/modules this task owns and must not touch -->

Own settings routes, the feed route and token store, and the deletion action. Reuse account checks, preference writes, filtered reads, and delivery hooks. Coordinate deletion with dispatch claims through their existing contracts.

## Acceptance evidence

- Run `pnpm validate`, `pnpm test:integration`, and `pnpm test:e2e`. Test immediate edits, channel changes, filter reuse, stable UIDs, `VALUE=DATE`, invalid signatures, and revocation after rotation.
- Test deletion during pending delivery. Verify session invalidation, push and feed revocation, and personal record cleanup. Test that one account cannot edit, delete, or rotate another account's calendar.
- Use iPhone WebKit for settings edits, channel changes, push test, subscription share, and delete and cancel. Capture settings, subscription, and deletion at 1440 and 390 px in Arabic RTL. Leave external Apple Calendar handoff for the owner's device.

## Blockers

None. D13 keeps the feed as a plain read-only ICS link with revocation. If it needs new owner decisions or extra complexity, drop it and record that in the PR.

## Done definition

The user can edit settings, revoke the feed, and remove account data and access. Attach test and screenshot evidence to the PR. Tick T005, change its Mermaid class to `done`, and run the roadmap check.
