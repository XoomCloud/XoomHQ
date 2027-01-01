import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id } from "../ids.js";

export const PermissionTierSchema = z.enum(["standard", "super", "admin", "disabled"]);
export type PermissionTier = z.infer<typeof PermissionTierSchema>;
export const StaffRoleSchema = z.enum(["standard", "super", "owner"]);

export const PermissionSchema = z.enum([
  "organization",
  "roles",
  "spaceCreate",
  "spaceMembers",
  "spaceDelete",
  "spaceSettings",
  "botCreate",
  "botIdentity",
  "botProfile",
  "personalRoster",
  "botRoster",
  "botArchive",
  "clearShared",
  "botDelete",
  "groups",
  "personalModels",
  "personalVault",
  "personalMemory",
  "botModels",
  "modelConnections",
  "modelPolicy",
  "approvedApps",
  "personalMcp",
  "customApps",
  "appGrants",
  "personalSkills",
  "skills",
  "publishPlugins",
  "vault",
  "revealSecrets",
  "memory",
  "memoryProvider",
  "voice",
  "voiceProvider",
  "messaging",
  "externalAccess",
  "computers",
  "deviceAccess",
  "computerProvider",
  "approvalRules",
  "approvalBypass",
  "personalRoutines",
  "routineEdit",
  "routineTriggers",
  "keys",
  "accountData",
  "botExport",
  "publicSharing",
  "spending",
  "usage",
  "adminSettings",
]);
export type Permission = z.infer<typeof PermissionSchema>;

export const AccessProfileSchema = z.object({
  role: StaffRoleSchema,
  managedSpaceIds: z.array(Id).max(500),
  tiers: z.partialRecord(PermissionSchema, PermissionTierSchema),
});
export type AccessProfile = z.infer<typeof AccessProfileSchema>;

export const accessRpc = {
  permissions: {
    current: oc.output(
      z.object({
        enabled: z.boolean(),
        owner: z.boolean(),
        canGrantOwner: z.boolean(),
        canManageUserSettings: z.literal(true).optional(),
        allowed: z.array(PermissionSchema),
      }),
    ),
    users: oc
      .input(z.object({ query: z.string().trim().max(120) }))
      .output(z.array(z.object({ id: Id, name: z.string(), email: z.string() }))),
    user: oc.input(z.object({ userId: Id })).output(
      z.object({
        owner: z.boolean(),
        canGrantOwner: z.boolean().optional(),
        profile: AccessProfileSchema,
        spaces: z.array(z.object({ id: Id, name: z.string(), organization: z.string() })),
        revision: z.string().nullable(),
      }),
    ),
    save: oc
      .input(
        z.object({
          userId: Id,
          profile: AccessProfileSchema,
          revision: z.string().datetime().nullable(),
        }),
      )
      .output(z.object({ revision: z.string().datetime() })),
  },
};

/** Owner-only capabilities are tied to the verified deployment identity. */
export const permissionPolicy = {
  organization: "owner",
  roles: "owner",
  spaceCreate: "super",
  spaceMembers: "space",
  spaceDelete: "owner",
  spaceSettings: "space",
  botCreate: "space",
  botIdentity: "standard",
  botProfile: "space",
  personalRoster: "personal",
  botRoster: "space",
  botArchive: "space",
  clearShared: "admin",
  botDelete: "owner",
  groups: "space",
  personalModels: "personal",
  personalVault: "personal",
  personalMemory: "personal",
  botModels: "space",
  modelConnections: "admin",
  modelPolicy: "owner",
  approvedApps: "personal",
  personalMcp: "standard",
  customApps: "admin",
  appGrants: "personal",
  personalSkills: "personal",
  skills: "space",
  publishPlugins: "owner",
  vault: "admin",
  revealSecrets: "owner",
  memory: "space",
  memoryProvider: "admin",
  voice: "space",
  voiceProvider: "standard",
  messaging: "space",
  externalAccess: "owner",
  computers: "space",
  deviceAccess: "admin",
  computerProvider: "owner",
  approvalRules: "personal",
  approvalBypass: "owner",
  personalRoutines: "personal",
  routineEdit: "space",
  routineTriggers: "owner",
  keys: "admin",
  accountData: "admin",
  botExport: "admin",
  publicSharing: "owner",
  spending: "owner",
  usage: "space",
  adminSettings: "owner",
} as const satisfies Record<
  Permission,
  "personal" | "standard" | "space" | "super" | "admin" | "owner"
>;

export function permits(profile: AccessProfile, spaceId: string, permission: Permission): boolean {
  if (profile.role === "owner") return false;
  const policy = permissionPolicy[permission];
  const tier = profile.tiers[permission] ?? profile.role;
  if (tier === "disabled") return false;
  if (policy === "standard") return true;
  // Preserve explicit restrictions recorded before personal self-service.
  if (policy === "personal") return profile.tiers[permission] !== "standard";
  if (policy === "owner" || tier === "standard") return false;
  if (policy === "space") return profile.managedSpaceIds.includes(spaceId);
  if (policy === "admin") return tier === "admin";
  return true;
}
