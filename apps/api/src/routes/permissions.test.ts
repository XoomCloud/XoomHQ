import { createRouterClient } from "@orpc/server";
import type { AccessProfile } from "@rakazo/contracts";
import { describe, expect, it, vi } from "vitest";
import { procedurePermissions } from "../auth/permissions.js";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";

const staff = {
  userId: "staff",
  email: "staff@example.test",
  spaceId: "space-1",
  isDeploymentOwner: true,
};
const support = { ...staff, userId: "support", email: "support@example.test" };
const standard: AccessProfile = { role: "standard", managedSpaceIds: [], tiers: {} };

function fixture(profile: AccessProfile | null = null) {
  const findUnique = vi.fn(async ({ where }: { where: { id: string } }) => ({
    email: where.id === support.userId ? support.email : staff.email,
    emailVerified: true,
    xoomhqAccessProfile: profile,
  }));
  const updateMany = vi.fn(async () => ({ count: 1 }));
  const verify = vi.fn(async (userId: string) => userId === support.userId);
  const router = createRouter({
    env: { supportAdmin: { email: support.email, verify }, adminEmails: [staff.email] },
    prisma: {
      routine: {
        findMany: async ({ where }: { where: { id: { in: string[] } } }) =>
          where.id.in.map((id) => ({
            userId: id === "other" ? "other" : staff.userId,
            emailSenders: null,
            webhookEnabled: id === "hook",
          })),
      },
      agentSkill: { findFirst: async () => ({ organizationId: "org", userId: null }) },
      space: { findUnique: async () => null },
      user: {
        findUnique,
        findFirst: findUnique,
        findMany: async () => [],
        updateMany,
      },
      spaceMember: {
        findMany: async () => [
          { space: { id: staff.spaceId, name: "Operations", organization: { name: "Example" } } },
        ],
      },
      userModelCredential: { updateMany },
      botMcpServer: { findMany: async () => [] },
    },
    events: {},
  } as unknown as RouterDeps);
  return {
    lead: createRouterClient(router, { context: { actor: staff, sessionId: "staff-session" } }),
    owner: createRouterClient(router, {
      context: { actor: support, sessionId: "support-session" },
    }),
    outside: createRouterClient(router, {
      context: { actor: { ...staff, spaceId: "space-2" }, sessionId: "staff-session" },
    }),
    updateMany,
    verify,
  };
}

describe("deployment user permissions", () => {
  it("defaults an existing or newly signed-in staff account without a profile to Standard", async () => {
    const { lead } = fixture();
    await expect(lead.permissions.current()).resolves.toEqual({
      enabled: true,
      owner: false,
      canGrantOwner: false,
      allowed: [
        "botIdentity",
        "personalRoster",
        "personalModels",
        "personalVault",
        "personalMemory",
        "approvedApps",
        "personalMcp",
        "appGrants",
        "personalSkills",
        "voiceProvider",
        "approvalRules",
        "personalRoutines",
      ],
    });
    await expect(lead.models.rename({ credentialId: "test", label: "Work" })).rejects.toMatchObject(
      { code: "FORBIDDEN" },
    );
  });

  it("separates own work from shared skills and protected routines", async () => {
    expect(procedurePermissions("agentSkills/create", {}).permissions).toEqual(["personalSkills"]);
    expect(procedurePermissions("agentSkills/create", { organization: true }).permissions).toEqual([
      "skills",
    ]);
    expect(procedurePermissions("routines/create", {}).permissions).toEqual(["personalRoutines"]);
    expect(procedurePermissions("routines/create", { useComputer: true }).permissions).toContain(
      "routineTriggers",
    );
    const { lead } = fixture();
    await expect(lead.agentSkills.remove({ skillId: "team" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(lead.routines.remove({ routineId: "other" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(lead.routines.update({ routineId: "hook", active: true })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(lead.routines.testRun({ routineId: "other" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(lead.bots.reorder({ botIds: ["one", "two"] })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
  it("honours Disabled for default and managed permissions, even for a lead", async () => {
    const { lead } = fixture({
      role: "super",
      managedSpaceIds: [staff.spaceId],
      tiers: { personalMcp: "disabled", botProfile: "disabled", personalModels: "disabled" },
    });
    const { allowed } = await lead.permissions.current();
    expect(allowed).not.toContain("personalMcp");
    expect(allowed).not.toContain("botProfile");
    expect(allowed).not.toContain("personalModels");
    expect(allowed).toContain("personalRoutines");
    expect(allowed).not.toContain("approvalBypass");
    await expect(lead.bots.update({ botId: "bot", instructions: "test" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
  it("maps personal overrides to the specific setting", () => {
    expect(
      procedurePermissions("spaceSettings/setOverride", { setting: "models" }).permissions,
    ).toEqual(["personalModels"]);
    expect(
      procedurePermissions("spaceSettings/setOverride", { setting: "voice" }).permissions,
    ).toEqual(["voiceProvider"]);
    expect(procedurePermissions("memory/setDefaultScope", { scope: "space" }).permissions).toEqual([
      "memory",
    ]);
    expect(
      procedurePermissions("memory/setDefaultScope", { scope: "account" }).permissions,
    ).toEqual(["personalMemory"]);
  });
  it("separates private choices from shared settings and secret disclosure", async () => {
    const { lead } = fixture();
    await expect(lead.bots.update({ botId: "bot", thinkingLevel: "high" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(lead.vault.reveal({ name: "example" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
  it("loads a member's own MCP assignments without managing the Space", async () => {
    await expect(fixture().lead.mcp.assignments.all()).resolves.toEqual([]);
  });
  it("keeps standing approvals restricted on both conversation routes", async () => {
    const { lead } = fixture();
    const card = { runId: "run", messageId: "msg", answer: "always" };
    await expect(lead.threads.answer({ ...card, botId: "bot" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      lead.externalConversations.answer({ ...card, externalConversationId: "chat" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("keeps bot instructions restricted even when a Standard user edits its appearance", async () => {
    const { lead } = fixture();
    await expect(
      lead.bots.update({ botId: "bot-1", name: "Renamed", instructions: "Restricted" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("enforces managed Space grants and a per-row reduction from Super User", async () => {
    const { lead, outside } = fixture({
      role: "super",
      managedSpaceIds: [staff.spaceId],
      tiers: { botProfile: "standard" },
    });
    await expect(lead.permissions.current()).resolves.toMatchObject({
      allowed: expect.arrayContaining(["botRoster"]),
    });
    const rosterInput = { botId: "bot-1", pinned: true };
    await expect(outside.bots.update(rosterInput)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      lead.bots.update({ ...rosterInput, instructions: "New instructions" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("checks the Space named in a mutation, even from a managed Space", async () => {
    const { lead } = fixture({ role: "super", managedSpaceIds: [staff.spaceId], tiers: {} });
    await expect(
      lead.spaces.rename({ spaceId: "space-2", name: "Other team" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("rejects Space invitations outside a delegated user's managed Spaces", async () => {
    const { lead } = fixture({ role: "super", managedSpaceIds: [staff.spaceId], tiers: {} });
    await expect(lead.spaces.invites.create({ spaceId: "space-2" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("lets the configured Owner demote an assigned Owner who has stale Space grants", async () => {
    const { owner, updateMany } = fixture({
      ...standard,
      role: "owner",
      managedSpaceIds: ["deleted-space"],
    });
    const user = await owner.permissions.user({ userId: staff.userId });
    expect(user).toMatchObject({
      owner: false,
      canGrantOwner: true,
      profile: { role: "owner", managedSpaceIds: [] },
    });
    const profile = { ...user.profile, role: "standard" } as const;
    await owner.permissions.save({ userId: staff.userId, profile, revision: user.revision });
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ xoomhqAccessProfile: profile }) }),
    );
  });

  it("honors a row-level Admin override without granting permission to edit users", async () => {
    const { lead, updateMany } = fixture({ ...standard, tiers: { modelConnections: "admin" } });
    await lead.models.rename({ credentialId: "test", label: "Work" });
    expect(updateMany).toHaveBeenCalledTimes(1);
    await expect(lead.permissions.users({ query: "" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("checks the support identity and never grants Owner through an override", async () => {
    const { owner, verify, updateMany } = fixture();
    await expect(owner.permissions.users({ query: "" })).resolves.toEqual([]);
    expect(verify).toHaveBeenCalledWith(support.userId);
    await expect(
      owner.permissions.save({
        userId: staff.userId,
        revision: null,
        profile: { ...standard, tiers: { roles: "admin" } },
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      owner.permissions.save({
        userId: support.userId,
        revision: null,
        profile: standard,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("lets the configured Owner promote a verified staff account", async () => {
    const { owner } = fixture();
    await expect(owner.permissions.current()).resolves.toMatchObject({ canGrantOwner: true });
    await expect(
      owner.permissions.save({
        userId: staff.userId,
        revision: null,
        profile: { ...standard, role: "owner" },
      }),
    ).resolves.toMatchObject({ revision: expect.any(String) });
  });

  it("lets an assigned Owner manage permissions while reserving Owner assignments", async () => {
    const { lead } = fixture({ ...standard, role: "owner" });
    await expect(lead.permissions.current()).resolves.toMatchObject({
      owner: true,
      canGrantOwner: false,
    });
    await expect(lead.permissions.users({ query: "" })).resolves.toEqual([]);
    await expect(
      lead.permissions.save({
        userId: "other-user",
        revision: null,
        profile: { ...standard, role: "owner" },
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      lead.permissions.save({
        userId: staff.userId,
        revision: null,
        profile: standard,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("saves a valid profile only at the revision the Owner edited", async () => {
    const { owner, updateMany } = fixture();
    const profile: AccessProfile = { ...standard, role: "super", managedSpaceIds: [staff.spaceId] };
    const result = await owner.permissions.save({ userId: staff.userId, revision: null, profile });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: staff.userId, deactivatedAt: null, xoomhqAccessUpdatedAt: null },
      data: { xoomhqAccessProfile: profile, xoomhqAccessUpdatedAt: new Date(result.revision) },
    });
    updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      owner.permissions.save({ userId: staff.userId, revision: null, profile }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
});
