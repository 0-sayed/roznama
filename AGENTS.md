# Roznama repository instructions

Use Node from `.nvmrc` and pnpm from `package.json`. Read the current task brief under `planning/roadmap/tasks/` before changing code.

## Layout

- `src/app/` holds the Next.js Arabic RTL interface and health route.
- `src/server/` owns environment validation, logging, and PostgreSQL access.
- `src/jobs/` contains host-scheduled job entrypoints.
- `src/modules/` contains the product boundaries for auth, preferences, sources, calendar, reminders, feeds, and admin.

## Development and checks

- Run `make setup` and `make infra` before `make dev`. Follow the README for worktree ports and origins.
- For a light check, run `pnpm format:check`, `pnpm lint`, and `pnpm test:unit <file>` for an affected test.
- For a normal check, run `make check`, affected unit tests, and the relevant browser tests through `pnpm test:e2e` when the app changes.
- Before a requested commit, run `pnpm validate` and the affected integration and browser checks. Use the hosted PR check for the full gate once the owner enables it.
- Use `pnpm test:integration` with the dedicated `roznama_test` database. Build with `pnpm build:app` before `pnpm test:e2e`.
- Run `pnpm roadmap:check` when changing the roadmap. Mark a task done and set its diagram class to `done` as soon as its implementation is finished and verified locally, before the PR merges.
- Commit only when asked. Keep secrets, local files, and generated evidence out of commits. Resolve review threads before merging.

## Data and security

- Use fixtures for local and CI source tests. Only the deployed fetch jobs on roznama.bandai.sa can call the official portals.
- Keep only the publisher fields allowed by D2. Use the legal clause and D3 rules for effective dates.
- Keep user data, provider credentials, OTPs, push endpoints and keys, and feed URLs out of logs.
- Use `Asia/Riyadh` for runtime, tests, and jobs. Keep the app and auth origins aligned for each worktree.
