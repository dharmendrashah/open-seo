#!/usr/bin/env bash
# Deploys OpenSEO to Cloud Run: a migration job, the web service (scale to zero)
# and a Cloud Scheduler job that wakes it every few hours. Idempotent: safe to
# re-run. Day-to-day releases go through infra/gcp/release.sh (GitHub Actions).
#
#   gcloud auth login            # once
#   ADMIN_DATABASE_URL=... infra/gcp/create-database.sh   # once: database and role on the shared Postgres
#   cp infra/gcp/prod.env.example infra/gcp/prod.env      # then fill it in
#   infra/gcp/deploy.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
# shellcheck source=config.sh
. "$HERE/config.sh"

envval() { { grep -E "^$1=" "$ENV_FILE" || true; } | head -1 | cut -d= -f2- | tr -d '"'; }
gc() { gcloud --project="$PROJECT" --quiet "$@"; }
[ -f "$ENV_FILE" ] || { echo "Missing $ENV_FILE (see infra/gcp/prod.env.example)"; exit 1; }

say "Checking gcloud auth and project $PROJECT"
gcloud auth print-access-token >/dev/null || { echo "Run: gcloud auth login"; exit 1; }
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')"
REGISTRY="$REGION-docker.pkg.dev/$PROJECT/$AR_REPO"
SERVICE_URL="$(gc run services describe "$WEB_SERVICE" --region="$REGION" --format='value(status.url)' 2>/dev/null || true)"
# The app trusts only the origin it is configured with: the public domain when
# there is one, otherwise the service's own URL.
APP_URL="${PUBLIC_URL:-${SERVICE_URL:-https://$WEB_SERVICE-$PROJECT_NUMBER.$REGION.run.app}}"

say "Enabling APIs"
gc services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
  secretmanager.googleapis.com cloudscheduler.googleapis.com

say "Service accounts"
for sa in "$RUNTIME_SA_NAME" "$SCHEDULER_SA_NAME"; do
  gc iam service-accounts describe "$sa@$PROJECT.iam.gserviceaccount.com" >/dev/null 2>&1 \
    || gc iam service-accounts create "$sa" --display-name="$sa"
done

say "Database"
gc secrets describe "$DB_SECRET" >/dev/null 2>&1 \
  || { echo "$DB_SECRET is missing. Run infra/gcp/create-database.sh first."; exit 1; }

say "Authentik: register $APP_URL for the openseo application"
URLS=(--app-url "$APP_URL" --app-url http://localhost:3001)
[ -z "$SERVICE_URL" ] || URLS+=(--app-url "$SERVICE_URL")
python3 "$ROOT/infra/authentik/setup.py" --env-file "$ENV_FILE" "${URLS[@]}"

secret_put() { # name value: adds a version only when the value changed
  if gc secrets describe "$1" >/dev/null 2>&1; then
    [ "$(gc secrets versions access latest --secret="$1" 2>/dev/null || true)" != "$2" ] \
      && printf '%s' "$2" | gc secrets versions add "$1" --data-file=- >/dev/null
  else
    printf '%s' "$2" | gc secrets create "$1" --data-file=- --replication-policy=automatic >/dev/null
  fi
  gc secrets add-iam-policy-binding "$1" --member="serviceAccount:$RUNTIME_SA" \
    --role=roles/secretmanager.secretAccessor >/dev/null
  return 0
}

say "Secrets"
gc secrets add-iam-policy-binding "$DB_SECRET" --member="serviceAccount:$RUNTIME_SA" \
  --role=roles/secretmanager.secretAccessor >/dev/null
SECRET_FLAGS="DATABASE_URL=$DB_SECRET:latest"
for key in $REQUIRED_SECRET_KEYS $OPTIONAL_SECRET_KEYS; do
  value="$(envval "$key")"
  if [ -z "$value" ]; then
    case " $REQUIRED_SECRET_KEYS " in *" $key "*) echo "missing $key in $ENV_FILE"; exit 1;; esac
    continue
  fi
  secret_put "$(secret_name "$key")" "$value"
  SECRET_FLAGS="$SECRET_FLAGS,$key=$(secret_name "$key"):latest"
done

say "Environment file"
ENV_YAML="$(mktemp)"
trap 'rm -f "$ENV_YAML"' EXIT
{
  for key in $PLAIN_ENV_KEYS; do
    value="$(envval "$key")"
    [ -z "$value" ] || printf '%s: "%s"\n' "$key" "$value"
  done
  printf 'BETTER_AUTH_URL: "%s"\n' "$APP_URL"
  printf 'OPENSEO_TELEMETRY_DISABLED: "1"\n'
  [ -z "$SERVICE_URL" ] || printf 'ALLOWED_HOST: "%s"\n' "${SERVICE_URL#https://}"
} > "$ENV_YAML"

say "Building the image (Cloud Build)"
gc artifacts repositories describe "$AR_REPO" --location="$REGION" >/dev/null 2>&1 \
  || gc artifacts repositories create "$AR_REPO" --repository-format=docker --location="$REGION"
gc builds submit "$ROOT" --config="$HERE/cloudbuild.yaml" --substitutions="_REPO=$REGISTRY" \
  --gcs-source-staging-dir="gs://${PROJECT}_cloudbuild/source" 2>/dev/null \
  || gc builds submit "$ROOT" --config="$HERE/cloudbuild.yaml" --substitutions="_REPO=$REGISTRY"

say "Migration job"
gc run jobs deploy "$MIGRATE_JOB" --image="$REGISTRY/app:latest" --region="$REGION" --service-account="$RUNTIME_SA" \
  --set-secrets="POSTGRES_DATABASE_URL=$DB_SECRET:latest" --command=pnpm --args=run,db:migrate:pg \
  --max-retries=0 --task-timeout=900s --cpu=1 --memory=1Gi
gc run jobs execute "$MIGRATE_JOB" --region="$REGION" --wait

# One instance: the app keeps its Workers runtime state on the instance's disk,
# and that state is not shared. Billed per request: an instance that CPU is
# allocated to between requests is kept alive by any stray traffic (the idle
# timer restarts on every request), which costs about $50 a month. The price is
# that background work (audits, rank checks) only progresses while requests
# arrive. To trade cost for that, deploy with --no-cpu-throttling.
deploy_web() {
  gc run deploy "$WEB_SERVICE" --image="$REGISTRY/app:latest" --region="$REGION" --service-account="$RUNTIME_SA" \
    --set-secrets="$SECRET_FLAGS" --env-vars-file="$ENV_YAML" \
    --port=8080 --cpu=1 --memory=2Gi --cpu-throttling --cpu-boost \
    --min-instances=0 --max-instances=1 --concurrency=80 --timeout=300 --allow-unauthenticated
}
say "Web service"
deploy_web

ACTUAL_URL="$(gc run services describe "$WEB_SERVICE" --region="$REGION" --format='value(status.url)')"
if [ "$ACTUAL_URL" != "$SERVICE_URL" ]; then
  say "Allowing the service's own host: $ACTUAL_URL"
  SERVICE_URL="$ACTUAL_URL"
  [ -n "$PUBLIC_URL" ] || APP_URL="$ACTUAL_URL"
  python3 "$ROOT/infra/authentik/setup.py" --env-file "$ENV_FILE" --app-url "$APP_URL" --app-url "$ACTUAL_URL" --app-url http://localhost:3001
  printf 'BETTER_AUTH_URL: "%s"\nALLOWED_HOST: "%s"\nOPENSEO_TELEMETRY_DISABLED: "1"\n' "$APP_URL" "${ACTUAL_URL#https://}" > "$ENV_YAML.next"
  grep -vE '^(BETTER_AUTH_URL|ALLOWED_HOST|OPENSEO_TELEMETRY_DISABLED):' "$ENV_YAML" >> "$ENV_YAML.next" || true
  mv "$ENV_YAML.next" "$ENV_YAML"
  deploy_web
fi

say "Wake-up schedule ($WAKE_CRON)"
if gc scheduler jobs describe "$WAKE_JOB" --location="$REGION" >/dev/null 2>&1; then verb=update; else verb=create; fi
gc scheduler jobs "$verb" http "$WAKE_JOB" --location="$REGION" --schedule="$WAKE_CRON" --time-zone=UTC \
  --uri="$SERVICE_URL/api/health" --http-method=GET --attempt-deadline=180s

say "Done: $APP_URL (service: $SERVICE_URL)"
echo "Origin host for the Cloudflare Worker: ${SERVICE_URL#https://}"
