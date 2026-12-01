import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { isChatGptSignInOffered } from "@/server/auth/chatgpt-sign-in";

// Unauthenticated: tells the sign-in page whether to offer Sign in with
// ChatGPT.
async function handleSignUpStatusRequest(): Promise<Response> {
  return Response.json(
    { chatGptSignIn: await isChatGptSignInOffered(env) },
    { headers: { "cache-control": "no-store" } },
  );
}

export const Route = createFileRoute("/api/sign-up-status")({
  server: {
    handlers: {
      GET: () => handleSignUpStatusRequest(),
    },
  },
});
