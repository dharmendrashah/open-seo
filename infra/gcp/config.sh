# Shared settings for the Google Cloud scripts. Sourced, not run.
HERE_CONFIG="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# Untracked, per-machine settings (PROJECT, REGION).
# shellcheck disable=SC1091
[ ! -f "$HERE_CONFIG/local.env" ] || . "$HERE_CONFIG/local.env"
PROJECT="${PROJECT:?set PROJECT (environment or infra/gcp/local.env)}"
REGION="${REGION:?set REGION (environment or infra/gcp/local.env)}"

# The public address of the app. Empty means the Cloud Run service URL.
PUBLIC_URL="${PUBLIC_URL-https://seo.elitale.com}"

AR_REPO="openseo"
WEB_SERVICE="openseo-web"
MIGRATE_JOB="openseo-migrate"
WAKE_JOB="openseo-wake"
# How often the sleeping service is woken so its scheduled work (rank checks,
# stale audit clean-up) runs. Each wake keeps the instance up for about fifteen
# minutes, which is what the cost estimate is based on.
WAKE_CRON="${WAKE_CRON:-0 */6 * * *}"

RUNTIME_SA_NAME="openseo-runtime"
SCHEDULER_SA_NAME="openseo-scheduler"
RUNTIME_SA="$RUNTIME_SA_NAME@$PROJECT.iam.gserviceaccount.com"
SCHEDULER_SA="$SCHEDULER_SA_NAME@$PROJECT.iam.gserviceaccount.com"

# Secret Manager names are shared by every project in the Google Cloud project,
# so each one carries the app's prefix: openseo-<env name, lower case, dashes>.
secret_name() { printf 'openseo-%s' "$(printf '%s' "$1" | tr 'A-Z_' 'a-z-')"; }
DB_SECRET="$(secret_name DATABASE_URL)"

# Values stored in Secret Manager from the env file and passed to the app under
# their own names. The first group is required, the second is stored when set.
REQUIRED_SECRET_KEYS="BETTER_AUTH_SECRET AUTHENTIK_CLIENT_SECRET"
OPTIONAL_SECRET_KEYS="DATAFORSEO_API_KEY TREG_API_TOKEN GOOGLE_CLIENT_SECRET GOOGLE_MAPS_API_KEY OPENROUTER_API_KEY CONTEXT_API_KEY CRAWLER_ACCESS_SECRET"

# Non-secret settings copied from the env file into the Cloud Run env.
PLAIN_ENV_KEYS="AUTHENTIK_ISSUER AUTHENTIK_CLIENT_ID AUTHENTIK_ADMIN_GROUP GOOGLE_CLIENT_ID OPENROUTER_BASE_URL OPENROUTER_MODEL"

# The env file the deploy reads (untracked; see infra/gcp/prod.env.example).
ENV_FILE="${ENV_FILE:-$HERE_CONFIG/prod.env}"

say() { printf '\n==> %s\n' "$*"; }
