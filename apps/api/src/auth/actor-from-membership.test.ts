import type { Auth } from "@rakazo/auth";
import type { PrismaClient } from "@rakazo/db";
import { requireMembership } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import { actorFromMembership, requestSessions } from "./request-session.js";

const actor = {
  userId: "user-1",
  spaceId: "space-support",
  email: "owner@example.test",
  isDeploymentOwner: false,
};
const user = { id: actor.userId, email: actor.email };

function prisma(options: { membership: boolean; failure?: Error }) {
  return {
    spaceMember: {
      findFirst: vi.fn(async () => {
        if (options.failure) throw options.failure;
        return options.membership ? { spaceId: actor.spaceId } : null;
      }),
    },
    deploymentSettings: {
      findUnique: vi.fn(async () => {
        throw new Error("Authorization must not read deployment owner settings");
      }),
    },
  } as unknown as PrismaClient;
}

describe("actorFromMembership", () => {
  it("returns no actor when the user is not a member of the requested Space", async () => {
    await expect(
      actorFromMembership(requireMembership(prisma({ membership: false }), user, "space-other")),
    ).resolves.toBeNull();
  });

  it("returns the actor for a real membership without reading deployment owner settings", async () => {
    const db = prisma({ membership: true });
    await expect(
      actorFromMembership(requireMembership(db, user, "space-support")),
    ).resolves.toEqual(actor);
    expect(db.deploymentSettings.findUnique).not.toHaveBeenCalled();
  });

  it("lets a membership query failure surface instead of looking signed out", async () => {
    const failure = new Error("database unavailable");
    await expect(
      actorFromMembership(
        requireMembership(
          prisma({
            membership: true,
            failure,
          }),
          user,
          "space-support",
        ),
      ),
    ).rejects.toBe(failure);
  });
});

describe("sessionActor", () => {
  it("refuses a member of a paused Space with the paused error", async () => {
    const db = {
      spaceMember: { findFirst: vi.fn(async () => ({ spaceId: actor.spaceId })) },
      space: { findUnique: vi.fn(async () => ({ pausedAt: new Date() })) },
    } as unknown as PrismaClient;
    const auth = {
      api: {
        getSession: vi.fn(async () => ({
          headers: new Headers(),
          response: { user, session: { id: "session-1" } },
        })),
      },
    } as unknown as Auth;
    const { sessionActor } = requestSessions({ auth, prisma: db });
    await expect(
      sessionActor(new Request("http://127.0.0.1/"), actor.spaceId),
    ).rejects.toMatchObject({ kind: "FORBIDDEN", code: "SPACE_PAUSED" });
  });
});

describe("Support SSO Space access", () => {
  function supportFixture(verified: boolean) {
    const createMembership = vi.fn(async () => ({ count: 1 }));
    const db = {
      spaceMember: {
        findFirst: vi.fn(async () =>
          createMembership.mock.calls.length ? { spaceId: actor.spaceId } : null,
        ),
        createMany: createMembership,
      },
      space: {
        findFirst: vi.fn(async () => ({
          id: actor.spaceId,
          name: "Private Space",
          organizationId: "other-org",
          isDefault: false,
        })),
      },
      member: { createMany: vi.fn(async () => ({ count: 0 })) },
      $queryRaw: vi.fn(async () => []),
    };
    const client = {
      ...db,
      $transaction: async (work: (transaction: typeof db) => Promise<unknown>) => work(db),
    } as unknown as PrismaClient;
    const auth = {
      api: {
        getSession: vi.fn(async () => ({
          headers: new Headers(),
          response: { user: { ...user, emailVerified: true }, session: { id: "session-1" } },
        })),
      },
      isBrokerSupportAccount: vi.fn(async () => verified),
    } as unknown as Auth;
    const { requestSession } = requestSessions({ auth, prisma: client, supportEmail: actor.email });
    const request = new Request("http://127.0.0.1", {
      headers: { "x-rakazo-space-id": actor.spaceId },
    });
    return { requestSession, request, db, createMembership };
  }

  it("opens a Space for a verified Support SSO session and leaves a normal Space scope", async () => {
    const { requestSession, request, createMembership } = supportFixture(true);
    await expect(requestSession(request)).resolves.toMatchObject({
      actor: { ...actor, supportAccess: true },
    });
    expect(createMembership).toHaveBeenCalledExactlyOnceWith({
      data: expect.objectContaining({ userId: user.id, spaceId: actor.spaceId, role: "support" }),
      skipDuplicates: true,
    });
  });

  it("requires broker verification even when the account email matches Support", async () => {
    const { requestSession, request, db, createMembership } = supportFixture(false);
    await expect(requestSession(request)).resolves.toBeNull();
    expect(db.spaceMember.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: user.id, spaceId: actor.spaceId, role: { not: "support" } },
      }),
    );
    expect(createMembership).not.toHaveBeenCalled();
  });
});
