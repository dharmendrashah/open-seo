import { genericOAuth } from "better-auth/plugins";
import { z } from "zod";
import { ensureSharedWorkspaceOrganization } from "@/server/auth/delegated-organization";
import { AuthRepository } from "@/server/auth/repositories/AuthRepository";
import {
  AUTHENTIK_DEFAULT_ADMIN_GROUP,
  AUTHENTIK_PROVIDER_ID,
} from "@/shared/authentik";

type AuthentikEnv = {
  AUTHENTIK_ISSUER?: string;
  AUTHENTIK_CLIENT_ID?: string;
  AUTHENTIK_CLIENT_SECRET?: string;
  AUTHENTIK_ADMIN_GROUP?: string;
};

const profileSchema = z.object({
  sub: z.string().min(1),
  email: z.string().email(),
  name: z.string().optional(),
  picture: z.string().optional(),
  groups: z.array(z.string()).optional(),
});

export function readAuthentikConfig(env: AuthentikEnv) {
  const issuerValue = env.AUTHENTIK_ISSUER?.trim();
  const clientId = env.AUTHENTIK_CLIENT_ID?.trim();
  const clientSecret = env.AUTHENTIK_CLIENT_SECRET?.trim();
  if (!issuerValue || !clientId || !clientSecret) {
    throw new Error(
      "AUTHENTIK_ISSUER, AUTHENTIK_CLIENT_ID and AUTHENTIK_CLIENT_SECRET are required in authentik mode",
    );
  }
  const issuer = new URL(
    issuerValue.endsWith("/") ? issuerValue : `${issuerValue}/`,
  );
  return {
    issuer,
    clientId,
    clientSecret,
    // Authentik serves its OpenID Connect endpoints under /application/o/, not
    // under the application's own issuer path.
    oauthBase: `${issuer.origin}/application/o`,
    adminGroup:
      env.AUTHENTIK_ADMIN_GROUP?.trim() || AUTHENTIK_DEFAULT_ADMIN_GROUP,
  };
}

export function hasAuthentikConfig(env: AuthentikEnv) {
  try {
    readAuthentikConfig(env);
    return true;
  } catch {
    return false;
  }
}

function isAuthentikAdmin(
  groups: readonly string[] | undefined,
  adminGroup: string,
) {
  return groups?.includes(adminGroup) === true;
}

// Better Auth creates the session before any hook sees the provider's
// profile, and only the profile carries the groups. getUserInfo records the
// outcome per address and the session hook, which runs a moment later in the
// same request, takes it.
const adminByEmail = new Map<string, boolean>();

function rememberRole(email: string, admin: boolean) {
  adminByEmail.set(email.toLowerCase(), admin);
}

function takeRole(email: string) {
  const key = email.toLowerCase();
  const admin = adminByEmail.get(key);
  adminByEmail.delete(key);
  return admin;
}

// An installation moved from the old Docker image keeps its projects in the
// organization local_noauth gave its one user. That one is the shared workspace
// there, so the people Authentik admits find the imported data.
const LEGACY_WORKSPACE_ORGANIZATION_ID = "delegated-local-admin";

async function sharedWorkspaceId() {
  if (await AuthRepository.organizationExists(LEGACY_WORKSPACE_ORGANIZATION_ID))
    return LEGACY_WORKSPACE_ORGANIZATION_ID;
  return ensureSharedWorkspaceOrganization();
}

/**
 * Puts a user who has just signed in through Authentik into the one shared
 * workspace and returns its id. Members of the Authentik admin group own it;
 * everyone else Authentik admits is an admin who can run projects but not
 * hand over ownership. Runs on every sign-in, so a change of group in
 * Authentik takes effect at the next one.
 */
export async function joinSharedWorkspace(userId: string) {
  const user = await AuthRepository.getHostedUser(userId);
  if (!user?.email) {
    throw new Error("Failed to resolve the Authentik user for session setup");
  }
  const admin = takeRole(user.email);
  const organizationId = await sharedWorkspaceId();
  await AuthRepository.ensureMember({
    userId,
    organizationId,
    role: admin === undefined ? undefined : admin ? "owner" : "admin",
  });
  return organizationId;
}

/** "Sign in with Authentik": OpenID Connect with PKCE against the configured server. */
export function authentikSignInPlugins(env: AuthentikEnv) {
  const { issuer, clientId, clientSecret, oauthBase, adminGroup } =
    readAuthentikConfig(env);
  const userInfoUrl = `${oauthBase}/userinfo/`;

  return [
    genericOAuth({
      config: [
        {
          providerId: AUTHENTIK_PROVIDER_ID,
          clientId,
          clientSecret,
          authorizationUrl: `${oauthBase}/authorize/`,
          tokenUrl: `${oauthBase}/token/`,
          userInfoUrl,
          issuer: issuer.toString(),
          scopes: ["openid", "profile", "email"],
          pkce: true,
          authentication: "post",
          getUserInfo: async (tokens) => {
            if (!tokens.accessToken) return null;
            const response = await fetch(userInfoUrl, {
              headers: { authorization: `Bearer ${tokens.accessToken}` },
            });
            if (!response.ok) return null;
            const profile = profileSchema.safeParse(await response.json());
            if (!profile.success) return null;
            const { sub, email, name, picture, groups } = profile.data;
            rememberRole(email, isAuthentikAdmin(groups, adminGroup));
            return {
              id: sub,
              email,
              // Authentik is the authority on who these people are.
              emailVerified: true,
              name: name || email.split("@")[0] || "OpenSEO User",
              image: picture,
            };
          },
        },
      ],
    }),
  ];
}
