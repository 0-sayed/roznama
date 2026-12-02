#!/usr/bin/env bash
# Read the URL Compose supplies to web and jobs. The supported deployment uses
# the private postgres service and one unescaped PostgreSQL database identifier.
read_active_database() {
  "$@" config --format json 2>/dev/null |
    jq -er '.services.web.environment.DATABASE_URL |
      capture("^postgres(?:ql)?://[^/@?#]+@postgres(?::5432)?/(?<database>[a-zA-Z_][a-zA-Z0-9_]{0,62})$").database' \
      2>/dev/null
}
