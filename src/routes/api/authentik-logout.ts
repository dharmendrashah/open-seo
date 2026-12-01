import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { isAuthentikAuthMode } from "@/lib/auth-mode";
import { readAuthentikConfig } from "@/server/auth/authentik-sign-in";

// The second half of sign-out: the app's own session is already gone, so send
// the browser to end the Authentik session as well. Authentik rejects a return
// address that comes without an id_token_hint, so none is sent.
function handleLogoutRequest(): Response {
  if (!isAuthentikAuthMode(env.AUTH_MODE)) {
    return new Response("Not found", { status: 404 });
  }
  const { issuer } = readAuthentikConfig(env);
  return new Response(null, {
    status: 302,
    headers: {
      location: new URL("end-session/", issuer).toString(),
      "cache-control": "no-store",
    },
  });
}

export const Route = createFileRoute("/api/authentik-logout")({
  server: {
    handlers: {
      GET: () => handleLogoutRequest(),
    },
  },
});
