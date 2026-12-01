# OpenSEO on Cloud Run: the app runs in its local Workers runtime (the same
# one as deploy/docker), with Postgres as its database. Built once at image
# build time, so a cold start takes seconds instead of a multi-minute build.
# Cloud Run's disk is not persistent: only the runtime's KV, file storage and
# workflow state live there. See docs/maintainers/cloud-run.md.
FROM node:22

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.30.1 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
RUN pnpm install --frozen-lockfile

COPY . .
# Postgres is reached only through the HYPERDRIVE binding, which wrangler.jsonc
# ships commented out; the runtime resolves it to the connection string given in
# CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE (see the entrypoint).
RUN sed -i '/^  \/\/ "hyperdrive": \[/,/^  \/\/ \],/ s#^  // #  #' wrangler.jsonc \
 && grep -q '^  "hyperdrive": \[' wrangler.jsonc

# The client bundle inlines these (vite envPrefix); they must match the runtime.
# Nothing secret is set at build time: the entrypoint supplies the runtime values.
ENV AUTH_MODE=authentik DATABASE_PROVIDER=postgres VITE_SHOW_DEVTOOLS=false
RUN pnpm run build

ENV PORT=8080
EXPOSE 8080
CMD ["sh", "deploy/cloudrun/entrypoint.sh"]
