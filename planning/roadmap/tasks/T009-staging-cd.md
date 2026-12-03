# T009 Staging-first continuous deployment

## Goal

Deploy tested main commits to staging from GitHub Actions. Require owner approval for production.

## Scope (in)

- Add the release controller, stage bootstrap, backup modes, and deployment workflow.
- Rehearse release recovery and record the owner runbook.

## Exclusions

Production rollout, live portal activation, and off-host backup provisioning.

## Requirement IDs

R25, R26, D7–D9, D17, and D18.

## Sources

[Requirements](../../context/business/requirements.md), [decisions](../../context/decisions.md), and [infrastructure](../../context/technical/infrastructure.md).

## Ownership

Own the release tools and launch runbook. Use the existing Compose, backup, and source contracts.

## Acceptance evidence

The workflow contract passed 18 event cases. The SSH harness covered the forced command and exact sudo grant. The Caddy harness covered validation before publication, both bind mount types, interrupted writes, and reload on retry. The Compose and timer tests passed.

The local release rehearsal used Docker, PostgreSQL, and a loopback HTTPS fixture. The previous image served requests and ran dispatch after a committed additive migration. Retry stopped the migration after the controller was killed. PostgreSQL rolled back the unfinished transaction. A signed backup restored to a separate database.

Initial staging validation passed 157 unit tests and 85 integration tests. Playwright passed 129 tests and skipped 17. The later combined launch run passed 167 unit tests and 85 integration tests. Playwright passed 141 tests and skipped 17. The app build passed, and the roadmap lists 10 tasks.

## Blockers

The full rehearsal and Caddy integration test require Caddy. The off-host backup test requires rclone. Host provisioning, public GHCR visibility, and live staging smoke tests remain launch gates.

## Accepted staging risks

- A single-file Caddy bind mount still requires an in-place write. Bootstrap validates the candidate, keeps a durable copy, and compares the written bytes.
- Migration compatibility depends on the expand-and-contract rule and rehearsal against the previous image.
- The SSH audit checks one connection context. Other OpenSSH `Match` rules can apply to real connections.
- The first live staging deploy will test real OpenSSH, sudo, and shared Caddy behavior.

## Deferred

An attacker with both the staging SSH key and package write access can deploy another image. Use `actions/attest-build-provenance` in a later release. Make sure that the digest, commit, and CI run match the trusted `main` workflow on the host.

## Done definition

Pass the local checks and rehearsal. Record the evidence and mark T009 done.
