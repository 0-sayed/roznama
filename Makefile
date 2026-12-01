.PHONY: setup infra dev check validate

setup:
	pnpm install --frozen-lockfile
	pnpm env:setup

infra:
	docker compose up -d --wait

dev:
	pnpm dev

check:
	pnpm format:check
	pnpm lint
	pnpm typecheck

validate:
	pnpm validate
