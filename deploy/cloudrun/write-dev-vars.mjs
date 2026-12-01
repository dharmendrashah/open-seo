// The Workers runtime reads its variables and secrets from dist/*/.dev.vars,
// which a build fills from the build's environment. This image builds once and
// runs anywhere, so the entrypoint writes them from the real environment.
import { writeFileSync } from "node:fs";

const KEYS = [
  "AUTH_MODE",
  "DATABASE_PROVIDER",
  "BETTER_AUTH_URL",
  "BETTER_AUTH_SECRET",
  "AUTHENTIK_ISSUER",
  "AUTHENTIK_CLIENT_ID",
  "AUTHENTIK_CLIENT_SECRET",
  "AUTHENTIK_ADMIN_GROUP",
  "ALLOWED_HOST",
  "DATAFORSEO_API_KEY",
  "TREG_API_TOKEN",
  "OPENROUTER_API_KEY",
  "OPENROUTER_BASE_URL",
  "OPENROUTER_MODEL",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_MAPS_API_KEY",
  "CONTEXT_API_KEY",
  "CRAWLER_ACCESS_SECRET",
  "OPENSEO_TELEMETRY_DISABLED",
  "DO_NOT_TRACK",
];

const lines = KEYS.flatMap((key) => {
  const value = process.env[key];
  return value ? [`${key}=${JSON.stringify(value)}`] : [];
});
for (const file of ["dist/server/.dev.vars", "dist/open_seo_audit/.dev.vars"]) {
  writeFileSync(file, `${lines.join("\n")}\n`, { mode: 0o600 });
}
