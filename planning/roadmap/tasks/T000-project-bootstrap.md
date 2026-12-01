# T000 — Project bootstrap

## Goal

Make one Roznama app build, boot, and run empty jobs from a clean checkout.

## Scope (in)

- Steps 1–3. Use lowercase `planning/`. Set up a public repository ([D17](../../context/decisions.md)) with a proprietary license, README, editor settings, and ignores for secrets and generated files. Once the owner authorizes repository setup, publish the foundation on `main`. Register the roadmap with the task runner and dry-run the graph. Apply the Step 3 rulesets after the first `CI` run: require up-to-date PRs, zero approvals, resolved threads, and the stable `CI` check. Block force pushes and deletion. Use squash with linear history and auto-delete merged head branches.
- Steps 4–7. Pin a supported Node LTS and pnpm across dev, CI, and the image. Use one private package and one strict, no-emit Next.js TypeScript configuration with the Step 4 flags. Add Next-aware ESLint, Prettier, and Knip. Keep original inputs and verbatim copy out of formatting. Add conventional PR title and merge checks, safe PR auto-assignment, and monthly Dependabot for Actions and grouped npm updates.
- Step 8. Create the Next.js App Router shell with Tailwind logical styles, `lang="ar"`, `dir="rtl"`, a manifest, and a stub service worker served with `Cache-Control: no-cache`. Add `/api/health` and module boundaries for auth, preferences, sources, calendar, reminders, feeds, and admin.
- Steps 8–9. Add a multi-stage Dockerfile and `.dockerignore`. Package Next.js standalone output, static files, and runnable Node job entrypoints in the same image. Give host cron a container command for each entrypoint, independent of pnpm and development packages. Stub `job:fetch` with `--silent` and `job:dispatch`. Both connect to PostgreSQL, log the run, and exit.
- Step 9. Use PostgreSQL only in local Compose. Pin one PostgreSQL major across local, CI, and deployment. Set up Drizzle configuration and `db:migrate`, with no product migrations yet. Use a pool that survives development reloads and can close in CLI jobs. Use a distinct `TEST_DATABASE_URL` and refuse integration tests against the app database. Isolate worktree database volumes, ports, app origins, and auth origins through `.wtcrc.json`.
- Step 9. Add `.env.example` and typed server-only validation for the infrastructure contract. Require database and origin values for the shell and require provider credentials when the owning feature enables them. Use `TZ=Asia/Riyadh` in local, container, test, and CI runs. Expose only the public VAPID key when push is added.
- Step 10. Add Pino JSON logs with validated request IDs and job run IDs. Redact credentials, OTPs, push endpoints and keys, and feed URLs and tokens. Externalize Pino in Next.js. Log readiness and pool errors without sensitive data. Close the job pool on failure and exit.
- Steps 11–12. Add a Vitest unit example, a PostgreSQL integration example, and a built-app Playwright smoke test for Chromium and iPhone WebKit. Wire `pnpm roadmap:check`, `pnpm validate`, and separate `pnpm test:integration` and `pnpm test:e2e` scripts. Keep local validation free of Docker. Document real commands in README, AGENTS.md, and a small Makefile. Import AGENTS.md from CLAUDE.md. Limit live portal access to the production fetch runner and require fixtures for local tests and CI.
- Steps 13–15. Use Gitleaks with Lefthook. Use `pnpm licenses list --json` for the GPL-3.0 and AGPL-3.0 license check. Run dependency audit separately. Use CI PostgreSQL for integration and browser tests. Build the production image on PRs and `main` without publishing it. Use pinned actions, least privilege, timeouts, stale-run cancellation, and one stable aggregate `CI` job.
- Steps 16–17. Smoke-test local and container entrypoints from a clean checkout. Stop worktree processes and services. Open the authorized bootstrap PR from `chore/t000-project-bootstrap`.

## Exclusions

Product screens, auth flows, app tables, portal access, notification sending, calendar feed, and production deployment. No Swagger, Redis, separate queues, monorepo tools, or Testcontainers.

## Requirement IDs

None. This task creates the foundation for T001–T006.

## Sources <!-- links into context/, never copied text -->

[Bootstrap](../../bootstrap.md), [stack decisions](../../context/decisions.md), [architecture](../../context/technical/architecture.md), [infrastructure](../../context/technical/infrastructure.md), [security](../../context/technical/security.md), [design system](../../context/design/design-system.md), [Neon review](../../.neon-bootstrap-review.md).

## Ownership <!-- files/modules this task owns and must not touch -->

Own root tooling, CI, the app and job shells, the pool and migration configuration, and local and container infrastructure. Leave the context, original inputs, and business modules free of feature changes.

## Acceptance evidence

- Run `pnpm roadmap:check`. Record a task-runner dry-run that finds only T000 runnable.
- Run `pnpm validate`, `pnpm test:integration`, and `pnpm test:e2e` after a clean install. Record the dedicated test database and passing Chromium and iPhone WebKit runs.
- Open `/` and `/api/health` on the built app. Capture the Arabic RTL shell at 1440 and 390 px. Check the manifest and worker cache header.
- Build the production image. Run fetch in normal and silent modes and run dispatch using the packaged Node entrypoints. Show PostgreSQL readiness, Riyadh time, redacted run logs, and clean exits with zero portal traffic.
- Boot two worktrees and show separate ports, database volumes, and derived URLs. Record passing CI audit, image build, and aggregate status.

## Blockers

None. D17 settles the repository and ruleset choice. Repository creation and the first push still need the owner's go-ahead.

## Done definition

The foundation boots from a clean checkout. Both packaged jobs exit cleanly and CI passes. Record the applied rulesets in the PR. When implementation and local verification pass, tick T000, change its Mermaid class to `done`, and run the roadmap check.
