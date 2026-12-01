# Marketing website (web/). Built from the repository root because the site
# imports files that live outside web/ (src/ and .agents/skills).
FROM node:22-bookworm

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@10.30.1 --activate

WORKDIR /app/web
COPY web/package.json web/pnpm-lock.yaml web/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY web ./
COPY .agents/skills/setup-openseo /app/.agents/skills/setup-openseo
# Shared code and data the site imports from the app (relative ../ paths).
COPY src /app/src

# Build-time values are inlined by Vite; see web/.env.example.
ARG VITE_TURNSTILE_SITE_KEY=
ENV VITE_TURNSTILE_SITE_KEY=$VITE_TURNSTILE_SITE_KEY
# Prerendering starts a temporary server that is refused inside the image
# build; the preview server below renders the same pages on request instead.
RUN sed -i 's/enabled: true,/enabled: false,/' vite.config.ts \
 && pnpm run build

ENV CLOUDFLARE_INCLUDE_PROCESS_ENV=true
EXPOSE 4322
HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4322/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["pnpm", "exec", "vite", "preview", "--host", "0.0.0.0", "--port", "4322"]
