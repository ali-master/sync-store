#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../../.."
bun install --frozen-lockfile --ignore-scripts --filter @usex/sync-store-docs
CF_PAGES=1 bun run --cwd apps/docs build
node apps/docs/scripts/check-pages.mjs
