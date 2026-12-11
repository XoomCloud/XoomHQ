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
      supportAdmin: { email: support.email, verify: async (id: string) => id === support.userId },
    },
    prisma: {
      ...prisma,
      $transaction: async (work: (tx: typeof prisma) => Promise<unknown>) => work(prisma),
    },
    events: {},
  } as unknown as RouterDeps);
  return {
    updateMany,
    findMembership,
    operator: createRouterClient(router, { context: { actor: support, sessionId: "confirmed" } }),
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

  it("rejects subscription authorization at the dispatcher", async () => {
    const { operator, findMembership } = fixture();
    // A raw client can send more than the typed client allows.
    const unsupported = { ...request, procedure: "models/beginOAuth" } as unknown as typeof request;
    await expect(operator.supportSettings.execute(unsupported)).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect(findMembership).not.toHaveBeenCalled();
  });
});
