import { createRouterClient } from "@orpc/server";
import { describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";

const spaceId = "team-space";
const subject = { id: "subject", email: "subject@example.test" };
const support = {
  userId: "support",
  email: "support@example.test",
  spaceId: "support-space",
  isDeploymentOwner: false,
  supportAccess: true as const,
};
const assigned = {
  ...support,
  userId: "assigned",
  email: "assigned@example.test",
  supportAccess: undefined,
};

function fixture() {
  const updateMany = vi.fn().mockResolvedValue({ count: 1 });
  const findMembership = vi.fn(async ({ where }) =>
    where.userId === subject.id && where.spaceId === spaceId
      ? { spaceId, organizationId: "example-org", member: { user: subject } }
      : null,
  );
  const oauth = {
    begin: vi.fn(async () => ({
      loginId: "attempt",
      provider: "openai-codex",
      mode: "auth-url" as const,
      verificationUri: "https://example.test/authorize",
      expiresInSeconds: 60,
    })),
    complete: vi.fn(async () => ({ status: "pending" as const })),
  };
  const prisma = {
    space: { findUnique: async () => null },
    user: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === support.userId
          ? { email: support.email, emailVerified: true }
          : where.id === assigned.userId
            ? {
                email: assigned.email,
                emailVerified: true,
                xoomhqAccessProfile: { role: "owner", managedSpaceIds: [], tiers: {} },
              }
            : { email: subject.email, emailVerified: true },
    },
    spaceMember: { findFirst: findMembership, updateMany },
    organizationModelConnection: {
      findFirst: async () => ({
        id: "connected-model",
        provider: "example",
        modelId: "example-model",
      }),
    },
  };
  const router = createRouter({
    env: {
      supportModelSignInKey: "test-support-key",
      supportAdmin: { email: support.email, verify: async (id: string) => id === support.userId },
    },
    prisma: {
      ...prisma,
      $transaction: async (work: (tx: typeof prisma) => Promise<unknown>) => work(prisma),
    },
    events: {},
    oauthLogins: oauth,
  } as unknown as RouterDeps);
  return {
    updateMany,
    findMembership,
    oauth,
    operator: createRouterClient(router, { context: { actor: support, sessionId: "confirmed" } }),
    differentSession: createRouterClient(router, {
      context: { actor: support, sessionId: "other" },
    }),
    localOwner: createRouterClient(router, { context: { actor: assigned, sessionId: "assigned" } }),
    withoutSession: createRouterClient(router, { context: { actor: support } }),
  };
}

const request = {
  userId: subject.id,
  spaceId,
  procedure: "models/organizationConnections/select" as const,
  input: { id: "connected-model" },
};

describe("support user settings", () => {
  it("saves the selected user's model in their own Space", async () => {
    const { operator, updateMany } = fixture();
    await expect(operator.supportSettings.execute(request)).resolves.toEqual({ ok: true });
    expect(updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { userId: subject.id, spaceId },
      data: {
        organizationModelConnectionId: "connected-model",
        organizationModelProvider: "example",
        organizationModelId: "example-model",
      },
    });
  });

  it("requires both the dedicated support identity and a session", async () => {
    const { localOwner, withoutSession, findMembership, updateMany } = fixture();
    await expect(localOwner.supportSettings.execute(request)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(withoutSession.supportSettings.execute(request)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(findMembership).not.toHaveBeenCalled();
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("refuses settings edits for a Space the selected user cannot access", async () => {
    const { operator, updateMany } = fixture();
    await expect(
      operator.supportSettings.execute({ ...request, spaceId: "unrelated" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("rejects API keys at the support dispatcher", async () => {
    const { operator, findMembership } = fixture();
    // A raw client can send more than the typed client allows.
    const unsupported = { ...request, procedure: "models/connect" } as unknown as typeof request;
    await expect(operator.supportSettings.execute(unsupported)).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(findMembership).not.toHaveBeenCalled();
  });

  it("starts a new subscription for the selected user and binds the attempt to support's session", async () => {
    const { operator, differentSession, localOwner, oauth } = fixture();
    const begin = {
      ...request,
      procedure: "models/beginOAuth" as const,
      input: { provider: "openai-codex", credentialId: "existing", makeDefault: true },
    };
    await expect(localOwner.supportSettings.execute(begin)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const started = (await operator.supportSettings.execute(begin)) as { loginId: string };
    expect(oauth.begin).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        userId: subject.id,
        spaceId,
        credentialId: null,
        settingsScope: "account",
        codePage: true,
        makeDefault: false,
      }),
    );
    const complete = {
      ...request,
      procedure: "models/completeOAuth" as const,
      input: { loginId: started.loginId },
    };
    await expect(differentSession.supportSettings.execute(complete)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      operator.supportSettings.execute({ ...complete, input: { loginId: "attempt" } }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(operator.supportSettings.execute(complete)).resolves.toEqual({
      status: "pending",
    });
    expect(oauth.complete).toHaveBeenCalledExactlyOnceWith(
      "attempt",
      expect.objectContaining({ userId: subject.id, spaceId }),
    );
  });
});
