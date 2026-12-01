# Cloud Run deployment

OpenSEO runs on Google Cloud Run at `https://seo.elitale.com`. Merging to `main` builds, migrates, rolls out and health-checks it (`.github/workflows/deploy.yaml`, `infra/gcp/release.sh`). Nobody deploys by hand except the first time.

## How it is put together

- **Image** (`deploy/cloudrun/Dockerfile`): the app is built once, at image build time. It runs in its local Workers runtime (the one `deploy/docker` uses), so a cold start takes seconds. Postgres is the database, reached through the runtime's Hyperdrive binding. The entrypoint writes the runtime's variables from the real environment, because a build bakes in only what it sees.
- **Web service** `openseo-web`: scale to zero, at most one instance, CPU allocated for the instance's whole life. One instance because the runtime keeps KV, file storage and workflow progress on the instance's disk, and that disk is not shared or persistent. CPU stays allocated so audits and rank checks keep running after the last request; the instance shuts down about fifteen minutes after it.
- **Migration job** `openseo-migrate`: the same image running `db:migrate:pg`, executed before each rollout. Migrations never run at service start and never by hand against the shared database.
- **Wake-up** `openseo-wake` (Cloud Scheduler): fetches `/api/health` every six hours so the sleeping service starts and runs its scheduled work (rank checks, stale audit clean-up). While it is awake the in-container scheduler fires every five minutes.
- **Database**: its own database and role on the shared Postgres server (never a new instance). The connection URL is the secret `openseo-database-url`.
- **Sign-in**: Authentik, application `openseo`. `infra/authentik/setup.py` registers every URL the app is reached on.
- **Domain**: a Cloudflare Worker (`infra/cloudflare`) proxies `seo.elitale.com` to the service. Cloud Run cannot map a custom domain in this region.

## Limits to know

- Cloud Run's disk is lost when the instance restarts, which includes every deploy. Lost: MCP client logins stored in KV, SAM chat history, and the progress of a site audit, rank check or AI visibility run that is in flight (re-run it). Everything in Postgres is kept.
- Scheduled rank checks that fall due while the service sleeps run at the next wake-up, up to six hours late. Change `WAKE_CRON` in `infra/gcp/config.sh` to trade cost for latency.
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

The estimate is about $5.90 a month without the free tier: roughly 55 hours of instance time (the wake-ups plus use), builds, image storage, secrets and the scheduler. Provider usage (DataForSEO or treg, Google) is extra. Watch the real figure in Cloud Billing, filtered by service (Cloud Run, Cloud Build, Secret Manager).
