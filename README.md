# Roznama

Roznama is an Arabic calendar for Saudi regulatory dates.

The [proprietary license](LICENSE) applies to this repository.

## Local setup

Use Node 22.23.2, pnpm 9.15.4, Docker Compose, and Gitleaks.

```sh
make setup
make infra
pnpm db:migrate
make dev
```

The app uses `http://127.0.0.1:3061`. The app and test databases use loopback ports `15454` and `15455`. Setup generates local PostgreSQL credentials in `.env`. See `.env.example` for each variable.

Use `APP_PORT`, `POSTGRES_PORT`, and `TEST_POSTGRES_PORT` to override ports. If a database port changes, update its URL or leave the URL blank for local derivation. If the app port changes, update both origins or leave both blank.

Run `wtc list` and `wtc start <index>` to set up a linked worktree. The worktree receives its own database ports and volumes. Run `pnpm dev` in that worktree. The launcher derives its app and auth origins from the allocated PostgreSQL port. Stop the app process and run `wtc stop <index>` when you finish. Use `docker compose down` for the primary checkout.

## Verification

```sh
pnpm roadmap:check
pnpm roadmap:dry-run
pnpm validate
pnpm test:integration
pnpm exec playwright install --only-shell chromium
pnpm exec playwright install webkit
pnpm test:e2e
```

Local validation runs without Docker. Integration and browser tests use Compose. Browser tests run against the staged production build from `pnpm build:app`. Set `T000_EVIDENCE_DIR` to a directory outside the checkout to save the two screenshots.

Only the future production fetch runner can contact the official portals. Use fixtures for local and CI source tests.

## Runtime

The Arabic shell is at `/`. The database readiness route is at `/api/health`. The dispatch and fetch jobs probe PostgreSQL and close their pools before exit.

Start the test database service before you run `pnpm test:integration` or `pnpm job:fetch --silent`. Both commands require a local `roznama_test` database. The local fetch command always uses portal fixtures. Both commands preload a Node guard that allows TCP connections only to literal loopback addresses and blocks external DNS and UDP. This also works on GitHub runners without network namespaces or extra host tools.

Use the [operations runbook](deploy/README.md) for the production Compose release, schedules, backups, and owner handover. The image listens on port `3000`.

The logical reminder key is `(event_id, schedule_version, lead_days, user_id, channel)`. The change notice key is `(batch_id, user_id)` across the sources in one fetch.
Push attempts track acceptance per installation generation. An acknowledgment confirms provider acceptance.
Local `pnpm job:dispatch` uses the guarded test database with network delivery disabled. Integration tests exercise delivery through loopback providers.
