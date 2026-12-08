# Roznama roadmap

Version 1.0 · 2026-11-30\
Basis · [Bootstrap Step 1](../bootstrap.md#step-1--planning-folder-ready) and [Roznama context](../context/README.md)\
[Task briefs](tasks/)

## Task Graph

| Done | Priority | Task | Size | Branch | Depends On | Context |
| ---- | -------- | ---- | ---- | ------ | ---------- | ------- |
| [x] | 10 | `T000` - Project bootstrap | L | `chore/t000-project-bootstrap` | — | `roadmap/tasks/T000-project-bootstrap.md`, `context/technical/infrastructure.md` |
| [x] | 20 | `T001` - Account onboarding and choices | L | `feat/t001-account-onboarding` | T000 | `roadmap/tasks/T001-account-onboarding.md`, `context/business/requirements.md`, `context/design/inventory.json` |
| [x] | 30 | `T002` - Official source ingestion | L | `feat/t002-official-source-ingestion` | T001 | `roadmap/tasks/T002-official-source-ingestion.md`, `context/business/sources.md`, `context/decisions.md` |
| [x] | 40 | `T003` - Calendar and event details | L | `feat/t003-calendar-event-details` | T002 | `roadmap/tasks/T003-calendar-event-details.md`, `context/business/requirements.md`, `context/design/inventory.json` |
| [x] | 50 | `T004` - Reminders and delivery | L | `feat/t004-reminders-delivery` | T003 | `roadmap/tasks/T004-reminders-delivery.md`, `context/technical/architecture.md`, `context/decisions.md` |
| [x] | 60 | `T005` - Settings and account lifecycle | L | `feat/t005-settings-account-lifecycle` | T004 | `roadmap/tasks/T005-settings-account-lifecycle.md`, `context/technical/security.md`, `context/design/inventory.json` |
| [x] | 70 | `T006` - Admin and pilot operations | L | `feat/t006-admin-pilot-operations` | T005 | `roadmap/tasks/T006-admin-pilot-operations.md`, `context/technical/infrastructure.md`, `context/decisions.md` |
| [x] | 80 | `T007` - Landing page and design polish | L | `feat/t007-landing-polish` | T006 | `roadmap/tasks/T007-landing-polish.md`, `context/design/copy-deck.json`, `context/design/design-system.md` |
| [x] | 90 | `T008` - Landing page, checkbox contrast, and device theme | L | `feat/t008-landing-redesign` | T007 | `roadmap/tasks/T008-landing-redesign.md`, `context/design/copy-deck.json`, `context/design/design-system.md` |
| [ ] | 100 | `T009` - Staging-first continuous deployment | L | `feat/launch-prep` | T008 | `roadmap/tasks/T009-staging-cd.md`, `context/technical/infrastructure.md`, `context/decisions.md` |
| [x] | 110 | `T010` - PWA redesign | L | `feat/redesign-pwa` | T008 | `roadmap/tasks/T010-redesign-pwa.md`, `context/design/design-system.md`, `context/decisions.md` |
| [x] | 120 | `T011` - Client theme and gazette recovery | L | `feat/client-theme` | T010 | `roadmap/tasks/T011-client-theme.md`, `context/design/design-system.md`, `context/decisions.md` |
| [x] | 130 | `T012` - Client feedback | L | `feat/client-feedback-2` | T011 | `roadmap/tasks/T012-client-feedback.md`, `context/design/design-system.md`, `context/decisions.md` |
| [x] | 140 | `T013` - Admin user insights | L | `feat/admin-user-insights` | T012 | `roadmap/tasks/T013-admin-user-insights.md`, `context/decisions.md`, `context/technical/security.md` |
