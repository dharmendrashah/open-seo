# Cloud Run deployment

OpenSEO runs on Google Cloud Run at `https://seo.elitale.com`. Merging to `main` builds, migrates, rolls out and health-checks it (`.github/workflows/deploy.yaml`, `infra/gcp/release.sh`). Nobody deploys by hand except the first time.

## How it is put together

- **Image** (`deploy/cloudrun/Dockerfile`): the app is built once, at image build time. It runs in its local Workers runtime (the one `deploy/docker` uses), so a cold start takes seconds. Postgres is the database, reached through the runtime's Hyperdrive binding. The entrypoint writes the runtime's variables from the real environment, because a build bakes in only what it sees.
- **Web service** `openseo-web`: scale to zero, at most one instance, billed per request. One instance because the runtime keeps KV, file storage and workflow progress on the instance's disk, and that disk is not shared or persistent. CPU is allocated only while a request is being handled: with CPU always allocated, stray internet traffic (a request every few minutes is enough) restarts the fifteen-minute idle timer, the instance never shuts down and costs about $50 a month.
- **Migration job** `openseo-migrate`: the same image running `db:migrate:pg`, executed before each rollout. Migrations never run at service start and never by hand against the shared database.
- **Wake-up** `openseo-wake` (Cloud Scheduler): fetches `/api/health` every six hours so the sleeping service starts. While it is awake the in-container scheduler fires every five minutes.
- **Database**: its own database and role on the shared Postgres server (never a new instance). The connection URL is the secret `openseo-database-url`.
- **Sign-in**: Authentik, application `openseo`. `infra/authentik/setup.py` registers every URL the app is reached on.
- **Domain**: a Cloudflare Worker (`infra/cloudflare`) proxies `seo.elitale.com` to the service. Cloud Run cannot map a custom domain in this region.

## Limits to know

- Background work is slow. A site audit, rank check or AI visibility run is a workflow that runs inside the instance, and with CPU only allocated during requests it moves at the pace of the requests that arrive: quickly while someone keeps the page open, barely at all otherwise. To run it properly, deploy with `--no-cpu-throttling` in `infra/gcp/deploy.sh` and expect about $50 a month.
- Cloud Run's disk is lost when the instance restarts, which includes every deploy. Lost: MCP client logins stored in KV, SAM chat history, and the progress of a site audit, rank check or AI visibility run that is in flight (re-run it). Everything in Postgres is kept.
- Scheduled rank checks that fall due while the service sleeps start at the next wake-up, up to six hours late, and then progress as described above.
- A request that arrives while the service sleeps waits for a cold start.

## First-time setup

```sh
gcloud auth login
printf 'PROJECT=<project>\nREGION=<region>\n' > infra/gcp/local.env
ADMIN_DATABASE_URL=<admin url of the shared server> infra/gcp/create-database.sh
cp infra/gcp/prod.env.example infra/gcp/prod.env   # fill it in; it is never committed
AUTHENTIK_BASE_URL=... AUTHENTIK_TOKEN=... AUTHENTIK_TEMPLATE_PROVIDER_PK=... infra/gcp/deploy.sh
GITHUB_REPO=<owner>/open-seo infra/gcp/setup-github-deploy.sh
cd infra/cloudflare && pnpm dlx wrangler@4 deploy -c wrangler.toml --var ORIGIN_HOST:<service host>
```

`deploy.sh` prints the origin host. Secret Manager names are shared by every project in the Google Cloud project, so every secret here is prefixed `openseo-`. `DATAFORSEO_API_KEY` wins over `TREG_API_TOKEN` when both are set.

## Releases, rollback, rotation

- **Release**: merge a pull request. Deploys change the image only, never the settings; to change a setting or a secret, edit `prod.env` and run `infra/gcp/deploy.sh` again.
- **Roll back**: `gcloud run services update-traffic openseo-web --region=<region> --to-revisions=<previous>=100`. A revision that fails to start never receives traffic. Migrations are not undone.
- **Worker deploys are manual** (no Cloudflare token in CI). Pass `-c wrangler.toml`: a leftover `.wrangler/deploy/config.json` from a local `vite build` otherwise makes wrangler deploy the wrong worker.

## Cost

The estimate is about $2.60 a month without the free tier: request time, cold starts, builds, image storage, secrets and the scheduler. Provider usage (DataForSEO or treg, Google) is extra. Watch the real figure in Cloud Billing, filtered by service (Cloud Run, Cloud Build, Secret Manager).
