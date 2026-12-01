# Cloudflare Self-Hosting: Operations

Day-to-day tasks after [initial setup](./SELF_HOSTING_CLOUDFLARE.md): connect the MCP server, render JavaScript in site audits, and manage telemetry. Updating and teammate access are covered in the [deploy guide](./SELF_HOSTING_CLOUDFLARE.md) (or the [legacy page](./SELF_HOSTING_CLOUDFLARE_LEGACY.md) for pre-alchemy deployments).

## Connect the MCP server

With Authentik sign-in (`AUTH_MODE=authentik`, the default for new deployments), MCP clients connect to `https://YOUR_WORKER_HOSTNAME/mcp` and sign in through Authentik, exactly as they connect to the hosted service; nothing needs to be enabled in Cloudflare. Follow the [MCP setup guide](https://openseo.so/docs/mcp) with your Worker URL in place of the hosted one.

### Through Cloudflare Access

With `AUTH_MODE=cloudflare_access`, use the same Cloudflare Access application that protects your OpenSEO Worker.
Managed OAuth is required for MCP clients.

If the deploy created your Access application (you didn't set `TEAM_DOMAIN` and `POLICY_AUD`), each `pnpm deploy:selfhost` turns Managed OAuth on and allows `localhost` and loopback redirect URIs, which CLI and desktop agents (Codex CLI, Claude Code) use. For web connectors, add their HTTPS redirect URIs with step 6 below; later deploys keep them. If you manage the Access application yourself, Managed OAuth is off by default; turn it on:

1. Open Cloudflare Zero Trust.
2. Go to `Access controls` -> `Applications`.
3. Find your OpenSEO application, then select `Edit`.
4. Go to `Additional settings` -> `OAuth`.
5. Turn on `Managed OAuth`.
6. In `Managed OAuth settings`, allow the redirect URIs your MCP clients use:
   - Allow `localhost` / loopback clients for CLI and desktop agents (Codex
     CLI, Claude Code) that register `http://localhost:PORT/callback`.
   - Add HTTPS redirect URIs for web connectors (a path may end in `/*`).
   - Without this, clients can't finish [Dynamic Client Registration](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/managed-oauth/)
     and log in but expose no tools.
7. Save.

MCP clients should connect to:

```text
https://YOUR_WORKER_HOSTNAME/mcp
```

## Manage accounts

Accounts live in Authentik: add or remove people, reset passwords and change group membership there. Members of the `authentik Admins` group (or the group named by `AUTHENTIK_ADMIN_GROUP`) own the shared workspace and everyone else Authentik admits is an admin of it; the role is set at each sign-in. An open session keeps working until it expires, so remove someone's sessions in OpenSEO's database if access must end at once.

### Switching from Cloudflare Access to Authentik

Existing users keep their data. Their rows were created from Cloudflare sign-ins and Authentik matches people by the `sub` it issues, so they sign in as new users who join the same `shared-workspace` organization and see the same projects. Set `AUTH_MODE=authentik` and the three `AUTHENTIK_*` values in `.env.selfhost` and redeploy. The deploy removes the Access application it created, so the app is reachable without Cloudflare's login from then on.

## AI visibility tracking

AI Visibility uses your `DATAFORSEO_API_KEY` (or `TREG_API_TOKEN`); tracked questions are sent to DataForSEO and billed directly by the provider. Set `OPENROUTER_API_KEY` for setup research, Prompt Research, and generated prompt suggestions. Deployment configures background collection and a five-minute cron that dispatches due daily, weekly, or monthly checks. The app shows the collection cost before a check or schedule starts. See the [AI Visibility guide](https://openseo.so/docs/ai-visibility).

## Render JavaScript in site audits

Site Audit can load pages in a browser before analyzing them. Turn on **Render JavaScript** when starting an audit if the site builds its content or links client-side (React and other single-page apps). Rendered audits take longer.

Rendering uses [Cloudflare Browser Run](https://developers.cloudflare.com/browser-run/) on your own Cloudflare account. The deploy binds a browser to the audit Worker, so the toggle works with no extra setup. **Rendering needs a paid Workers plan.** The free plan allows one browser action every ten seconds, which is too slow for a crawl. The paid plan includes 10 browser hours a month, then bills $0.09 per browser hour.

Some sites block Cloudflare's browser. To render those pages through [Context.dev](https://www.context.dev) instead, create a Context account, set `CONTEXT_API_KEY` in `.env.selfhost`, and redeploy. OpenSEO calls Context only for pages that Browser Run could not render, and for Shopify store pages that Shopify rate limits while project setup or AI Visibility setup reads your site. Each of those pages uses one Context credit on your Context account.

Docker deployments have no browser. On Docker, set `CONTEXT_API_KEY` in `deploy/standalone/.env` and apply it as described in [Enable features](./SELF_HOSTING_DOCKER.md#enable-features) to render every page through Context. On the [older Docker image](./SELF_HOSTING_DOCKER_LEGACY.md), set it in `.env` and run `docker compose up -d --force-recreate open-seo`. Until the key is set, the **Render JavaScript** toggle stays disabled with a setup note.

## Telemetry

OpenSEO collects anonymized telemetry for core usage events: heartbeats with aggregate counts (installs, users, projects, feature usage) tied to a random install ID, sent every 5 minutes during the first two hours after install, then at most once daily. No URLs, keywords, prompts, emails, or IP-derived location are collected, and idle installs send nothing.

Heartbeats are triggered by requests to the app or MCP server. Requests to `/api/health` do not trigger telemetry, matching Docker's behavior.

To disable it, set `OPENSEO_TELEMETRY_DISABLED=1` in `.env.selfhost` and redeploy. Docker and [legacy deployments](./SELF_HOSTING_CLOUDFLARE_LEGACY.md): set it (or `DO_NOT_TRACK=1`) as an environment variable / Worker variable instead.
