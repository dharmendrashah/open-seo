#!/bin/sh
# Cloud Run entrypoint: validate the environment, hand the runtime its settings and serve with
# the five-minute scheduler. DATABASE_URL comes from Secret Manager; migrations run in their own job.
set -e

: "${DATABASE_URL:?DATABASE_URL is required}"
export POSTGRES_DATABASE_URL="$DATABASE_URL"
export CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE="$DATABASE_URL"

pnpm exec tsx scripts/selfhost-preflight.ts
node deploy/cloudrun/write-dev-vars.mjs

exec node scripts/selfhost-scheduler.mjs
