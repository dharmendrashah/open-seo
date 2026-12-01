# BadSEO: the deliberately broken site used as an audit test fixture.
FROM node:22-bookworm

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@10.30.1 --activate

WORKDIR /app/tests/badseo
COPY tests/badseo/package.json tests/badseo/pnpm-lock.yaml tests/badseo/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY tests/badseo ./
# The site imports the audit issue list from the app (src/lib.ts).
COPY src/shared/audit-issues.ts src/shared/audit-limits.ts /app/src/shared/
RUN pnpm exec vite build

ENV CLOUDFLARE_INCLUDE_PROCESS_ENV=true
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8787/').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"
CMD ["pnpm", "exec", "vite", "preview", "--host", "0.0.0.0", "--port", "8787"]
