import { ORPCError } from "@orpc/server";
import type { AccessProfile, Actor, Permission, RpcPath } from "@rakazo/contracts";
import { AccessProfileSchema, permits } from "@rakazo/contracts";
import { personalOrOrganizationItemIn, readJsonColumn, runAsSystem } from "@rakazo/db";
import type { RouterDeps } from "../router.js";
import { deploymentOwnerKind } from "./admins.js";

export type AccessDeps = Pick<RouterDeps, "prisma" | "env">;
export const standardProfile: AccessProfile = { role: "standard", tiers: {}, managedSpaceIds: [] };

export function permissionsEnabled({ env }: AccessDeps) {
  return Boolean(env?.supportAdmin || env?.adminEmails?.length);
}

export function profileFromRow(id: string, value: unknown): AccessProfile {
  if (value == null) return standardProfile;
  return readJsonColumn(
    AccessProfileSchema,
    value,
    {
      table: "user",
      column: "xoomhqAccessProfile",
      id,
    },
    "reject",
  );
}

export async function actorPermissions(deps: AccessDeps, actor: Actor) {
  const ownerKind = await deploymentOwnerKind(deps, actor.userId);
  if (ownerKind) return { ownerKind, profile: standardProfile };
  const row = await deps.prisma.user.findUnique({
    where: { id: actor.userId },
    select: { xoomhqAccessProfile: true },
  });
  if (!row) throw new ORPCError("UNAUTHORIZED");
  return { ownerKind: null, profile: profileFromRow(actor.userId, row.xoomhqAccessProfile) };
}

export function canManageSharedSpaceSettings(deps: AccessDeps, actor: Actor) {
  if (!permissionsEnabled(deps)) return Promise.resolve(false);
  return runAsSystem(
    "authorize shared Space settings management",
    async () => (await deploymentOwnerKind(deps, actor.userId)) !== null,
  );
}

export async function requirePermissionsOwner(deps: AccessDeps, actor: Actor) {
  const ownerKind = await deploymentOwnerKind(deps, actor.userId);
  if (!ownerKind) throw new ORPCError("FORBIDDEN");
  return ownerKind;
}

export async function assertPermissions(
  deps: AccessDeps,
  actor: Actor,
  permissions: readonly Permission[],
  spaceId = actor.spaceId,
) {
  if (!permissions.length || !permissionsEnabled(deps)) return;
  await runAsSystem("read the signed-in user's deployment permission profile", async () => {
    const { ownerKind, profile } = await actorPermissions(deps, actor);
    if (!ownerKind && permissions.some((permission) => !permits(profile, spaceId, permission))) {
      throw new ORPCError("FORBIDDEN", { message: "You do not have permission for this change." });
    }
  });
}

const protectedProcedures = {
  organization: ["organizations/create", "organizations/rename", "organizations/remove"],
  roles: [
    "organizations/members/setRole",
    "organizations/members/remove",
    "organizations/members/addUser",
    "organizations/members/cancelSsoAccess",
    "spaces/members/remove",
    "spaces/members/cancelSsoAccess",
    "organizations/invitations/create",
    "organizations/invitations/cancel",
  ],
  spaceCreate: ["spaces/create"],
  spaceMembers: [
    "spaces/members/add",
    "spaces/members/addUser",
    "spaces/invites/create",
    "spaces/invites/cancel",
  ],
  spaceDelete: ["spaces/remove"],
  spaceSettings: ["spaces/rename"],
  botCreate: [
    "bots/create",
    "bots/createFromTemplate",
    "bots/duplicate",
    "bots/importCreate",
    "bots/importMany",
  ],
  botIdentity: [],
  botProfile: ["bots/restoreInstructions", "botAvatars/createDesigner"],
  personalRoster: [],
  botRoster: [
    "bots/reorder",
    "botSections/create",
    "botSections/reorder",
    "botSections/update",
    "botSections/remove",
  ],
  botArchive: ["bots/archive", "bots/restore", "groups/archive", "groups/restore"],
  clearShared: ["threads/clear"],
  botDelete: ["bots/remove", "groups/remove"],
  groups: ["groups/create", "groups/duplicate"],
  botModels: [],
  personalModels: [
    "models/setRole",
    "models/setDefault",
    "models/setBackups",
    "models/setMedia",
    "models/organizationConnections/select",
  ],
  modelConnections: [
    "models/connect",
    "models/beginOAuth",
    "models/completeOAuth",
    "models/finishOAuth",
    "models/submitOAuthCode",
    "models/disconnect",
    "models/rename",
    "models/probeOpenAiCompatible",
    "models/probeCatalog",
    "models/saveModelSettings",
  ],
  modelPolicy: [
    "models/deployment/update",
    "models/organizationConnections/create",
    "models/organizationConnections/remove",
    "models/organizationConnections/setDefault",
  ],
  approvedApps: [
    "connections/begin",
    "connections/complete",
    "connections/rename",
    "connections/revoke",
  ],
  personalMcp: [
    "mcp/servers/create",
    "mcp/servers/createForBots",
    "mcp/servers/update",
    "mcp/servers/connect",
    "mcp/servers/save",
    "mcp/servers/test",
    "mcp/servers/remove",
    "mcp/oauth/begin",
    "mcp/oauth/complete",
    "mcp/oauth/disconnect",
  ],
  customApps: [
    "integrationSetup/save",
    "mcp/servers/createForOrganization",
    "capabilities/install",
    "capabilities/remove",
    "capabilities/pluginParts",
    "pageApps/install",
    "pageApps/remove",
  ],
  appGrants: ["mcp/assignments/replace", "mcp/assignments/approve", "mcp/servers/agents"],
  personalSkills: [],
  skills: [
    "skills/stop",
    "skills/start",
    "skills/testRun",
    "skills/appendEvent",
    "skills/updateDraft",
    "skills/save",
    "skills/remove",
  ],
  publishPlugins: ["marketplace/review"],
  personalVault: ["vault/put", "vault/remove", "vault/bots"],
  vault: [
    "vault/import",
    "botSecrets/put",
    "botSecrets/remove",
    "agentSecrets/put",
    "agentSecrets/remove",
    "credentialProviders/connect",
    "credentialProviders/createPairing",
    "credentialProviders/sync",
    "credentialProviders/disconnect",
    "credentialProviders/saveLogin",
    "credentialProviders/makeLoginBot",
  ],
  revealSecrets: [
    "vault/reveal",
    "bots/revealWebhookSecret",
    "organizations/vault/signIn",
    "organizations/vault/revokeSession",
    "organizations/vault/create",
    "organizations/vault/setAgents",
    "organizations/vault/remove",
  ],
  personalMemory: [],
  memory: [],
  memoryProvider: ["memory/connectProvider", "memory/updateProvider", "memory/disconnectProvider"],
  voice: [],
  voiceProvider: ["voice/connect", "voice/disconnect", "voice/setVoice", "voice/setSpeechModel"],
  messaging: [
    "messaging/link/start",
    "messaging/identities/setBot",
    "messaging/installations/start",
    "messaging/installations/complete",
    "messaging/installations/remove",
  ],
  externalAccess: [
    "externalConversations/updatePolicy",
    "messaging/channels/respond",
    "messaging/connections/respond",
    "connections/beginForOrganization",
    "connections/reconnectOrganization",
    "bots/claimEmailAddress",
    "bots/ensureWebhookSecret",
    "bots/rotateWebhookSecret",
  ],
  computers: [
    "cloudComputers/size/set",
    "bots/setComputer",
    "computer/boot",
    "computer/stop",
    "computer/recover",
    "computer/reset",
    "computer/restoreHomeVersion",
    "computer/uploadFile",
  ],
  deviceAccess: [
    "computer/takeover",
    "computer/input",
    "computer/commands",
    "computer/terminalUrl",
    "devices/grant",
    "devices/claim",
  ],
  computerProvider: [
    "computerProvider/update",
    "computerProvider/account/update",
    "computerProvider/account/signIn/begin",
    "computerProvider/account/signIn/complete",
  ],
  approvalRules: ["approvalRules/set", "approvalRules/remove", "autoReview/set"],
  approvalBypass: [],
  personalRoutines: ["routines/create"],
  routineEdit: [],
  routineTriggers: ["routines/mcpEventServers", "routines/mcpEventTypes"],
  keys: ["apiKeys/create", "mcpConsent"],
  accountData: ["export/accountToken"],
  botExport: ["export/bot", "memory/exportMarkdown"],
  publicSharing: [
    "pages/setVisibility",
    "pageReviews/grant",
    "pageReviews/revoke",
    "pageReviews/publish",
  ],
  spending: [
    "spendingLimit/set",
    "paymentWallet/connect",
    "paymentWallet/disconnect",
    "billing/changeTier",
    "billing/checkout",
    "billing/portal",
    "billing/purchaseCredits",
    "billing/setMonthlyCredits",
    "billing/selectFunding",
    "billing/switchToYearly",
    "billing/renewTrial",
    "billing/endTrial",
    "billing/redeemCreditCode",
  ],
  usage: ["usage/breakdown", "usage/list", "usage/summary", "billing/computerUsage"],
  adminSettings: [
    "deployment/update",
    "updater/apply",
    "updater/check",
    "accessGrants/create",
    "accessGrants/list",
    "accessGrants/revoke",
  ],
} as const satisfies Record<Permission, readonly RpcPath[]>;

const protectedPaths = new Map<string, Permission>(
  Object.entries(protectedProcedures).flatMap(([permission, paths]) =>
    paths.map((path) => [path, permission as Permission]),
  ),
);

export function procedurePermissions(path: string, input: unknown) {
  const permission = protectedPaths.get(path);
  const result = permission ? [permission] : [];
  const data = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  if (
    (path === "approvalRules/set" && data.effect === "always_allow") ||
    (path === "autoReview/set" &&
      (data.skipApprovals === true ||
        data.enabled === true ||
        data.mode === "never" ||
        data.mode === "auto")) ||
    ((path === "threads/answer" || path === "externalConversations/answer") &&
      (data.answer === "always" || data.answer === "always_allow"))
  )
    result.push("approvalBypass");
  if (
    path === "mcp/servers/create" ||
    path === "mcp/servers/createForBots" ||
    path === "mcp/servers/save" ||
    path === "mcp/servers/connect" ||
    (path === "mcp/oauth/begin" && (data.card || data.botId))
  )
    result.push("appGrants");
  if (path === "agentSkills/create") result.push(data.organization ? "skills" : "personalSkills");
  if (path === "memory/setDefaultScope")
    result.push(data.scope === "account" ? "personalMemory" : "memory");
  if (path === "spaceSettings/setOverride") {
    // These copies are keyed by both member and Space. Renaming a Space remains separate.
    result.push(
      data.setting === "credentials"
        ? "personalVault"
        : data.setting === "voice"
          ? "voiceProvider"
          : data.setting === "models"
            ? "personalModels"
            : data.setting === "confirmations"
              ? "approvalRules"
              : "spaceSettings",
    );
  }
  if (path === "bots/update" || path === "groups/update") {
    const edits = new Set<Permission>();
    for (const [field, value] of Object.entries(data)) {
      if (
        value === undefined ||
        ["botId", "groupId", "expectedSettings", "expectedInstructions"].includes(field)
      )
        continue;
      if (field === "pinned" || field === "sectionId") edits.add("botRoster");
      else if (
        ["crossSpaceCommunication", "fleetManagement", "disabledBuiltinTools"].includes(field)
      )
        edits.add("externalAccess");
      else if (["modelProvider", "modelId", "modelCredentialId", "thinkingLevel"].includes(field))
        edits.add("botModels");
      else if (field === "memoryScope") edits.add("memory");
      else if (["voiceId", "autoSpeak"].includes(field)) edits.add("voice");
      else if (path === "bots/update" && ["name", "color", "avatarSet"].includes(field))
        edits.add("botIdentity");
      else edits.add(path === "bots/update" ? "botProfile" : "groups");
    }
    result.push(...edits);
  }
  if (
    (path === "routines/create" || path === "routines/update") &&
    (data.webhookEnabled === true ||
      data.githubEnabled === true ||
      data.emailSenders ||
      data.messageProvider ||
      data.watch ||
      data.useComputer === true)
  )
    result.push("routineTriggers");
  // These calls name a Space other than the one bound to the session.
  const explicitSpace =
    (path === "spaces/rename" ||
      path === "spaces/remove" ||
      path === "spaces/members/add" ||
      path === "spaces/members/remove" ||
      path === "spaces/members/addUser" ||
      path === "spaces/members/cancelSsoAccess" ||
      path === "spaces/invites/create" ||
      path === "spaces/invites/cancel") &&
    typeof data.spaceId === "string"
      ? data.spaceId
      : undefined;
  return { permissions: result, spaceId: explicitSpace };
}

// A partial edit can keep existing external triggers. Authorize the saved record too.
export async function workPermissions(
  deps: AccessDeps,
  actor: Actor,
  path: string,
  input: unknown,
): Promise<Permission[]> {
  if (!permissionsEnabled(deps)) return [];
  const data = input as { skillId: string; routineId: string; routineIds: string[] };
  if (path === "agentSkills/update" || path === "agentSkills/remove") {
    const row = await deps.prisma.agentSkill.findFirst({
      where: { id: data.skillId, ...personalOrOrganizationItemIn(actor) },
      select: { userId: true, organizationId: true },
    });
    if (!row || (!row.organizationId && row.userId !== actor.userId))
      throw new ORPCError("NOT_FOUND");
    return [row.organizationId ? "skills" : "personalSkills"];
  }
  if (
    ![
      "routines/update",
      "routines/remove",
      "routines/testRun",
      "threads/sendWithRoutines",
    ].includes(path)
  )
    return [];
  const ids = [
    ...new Set(path === "threads/sendWithRoutines" ? data.routineIds : [data.routineId]),
  ];
  const rows = await deps.prisma.routine.findMany({
    where: { spaceId: actor.spaceId, id: { in: ids } },
    select: {
      userId: true,
      webhookEnabled: true,
      githubEnabled: true,
      emailSenders: true,
      messageProvider: true,
      watch: true,
      computerPromptHash: true,
    },
  });
  if (!ids.length || ids.length !== rows.length) throw new ORPCError("NOT_FOUND");
  const required = new Set<Permission>();
  for (const row of rows) {
    required.add(row.userId === actor.userId ? "personalRoutines" : "routineEdit");
    if (
      row.webhookEnabled ||
      row.githubEnabled ||
      row.emailSenders !== null ||
      row.messageProvider ||
      row.watch ||
      row.computerPromptHash
    )
      required.add("routineTriggers");
  }
  return [...required];
}
