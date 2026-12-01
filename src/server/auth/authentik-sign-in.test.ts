import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthRepository } from "@/server/auth/repositories/AuthRepository";
import { joinSharedWorkspace, readAuthentikConfig } from "./authentik-sign-in";

vi.mock("@/server/auth/repositories/AuthRepository", () => ({
  AuthRepository: {
    getHostedUser: vi.fn(),
    upsertDelegatedOrganization: vi.fn(),
    organizationExists: vi.fn(),
    ensureMember: vi.fn(),
  },
}));

describe("readAuthentikConfig", () => {
  it("serves the endpoints under /application/o/ whatever the issuer's slug", () => {
    const config = readAuthentikConfig({
      AUTHENTIK_ISSUER: "https://auth.example.com/application/o/openseo",
      AUTHENTIK_CLIENT_ID: "openseo",
      AUTHENTIK_CLIENT_SECRET: "secret",
    });

    expect(config.issuer.toString()).toBe(
      "https://auth.example.com/application/o/openseo/",
    );
    expect(config.oauthBase).toBe("https://auth.example.com/application/o");
    expect(config.adminGroup).toBe("authentik Admins");
  });

  it("refuses to start without the client", () => {
    expect(() =>
      readAuthentikConfig({ AUTHENTIK_ISSUER: "https://auth.example.com/" }),
    ).toThrow("AUTHENTIK_CLIENT_ID");
  });
});

describe("joinSharedWorkspace", () => {
  beforeEach(() => {
    vi.mocked(AuthRepository.getHostedUser).mockResolvedValue({
      id: "u1",
      email: "ada@example.com",
      name: "Ada",
    });
  });

  it("joins the organization an imported legacy installation lives in", async () => {
    vi.mocked(AuthRepository.organizationExists).mockResolvedValue(true);

    expect(await joinSharedWorkspace("u1")).toBe("delegated-local-admin");
  });

  it("puts the user in the shared workspace without touching an existing role", async () => {
    vi.mocked(AuthRepository.organizationExists).mockResolvedValue(false);

    const organizationId = await joinSharedWorkspace("u1");

    expect(organizationId).toBe("shared-workspace");
    expect(AuthRepository.ensureMember).toHaveBeenCalledWith({
      userId: "u1",
      organizationId: "shared-workspace",
      role: undefined,
    });
  });
});
