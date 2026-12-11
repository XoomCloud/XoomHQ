import { ORPCError } from "@orpc/server";
import { PermissionSchema, permissionPolicy, permits } from "@rakazo/contracts";
import { accountPreferencesChangesScope, recordAuditEvent, runAsSystem } from "@rakazo/db";
import { configuredOwnerEmail } from "../auth/admins.js";
import {
  actorPermissions,
  permissionsEnabled,
  profileFromRow,
  requirePermissionsOwner,
} from "../auth/permissions.js";
import type { RouterContext } from "./context.js";

export function permissionsRoutes({ deps, authed }: RouterContext) {
  async function loadUser(userId: string) {
    const row = await deps.prisma.user.findFirst({
      where: { id: userId, deactivatedAt: null },
      select: {
        email: true,
        emailVerified: true,
        xoomhqAccessProfile: true,
        xoomhqAccessUpdatedAt: true,
      },
    });
    if (!row) throw new ORPCError("NOT_FOUND");
    return row;
  }

  function memberships(userId: string) {
    return deps.prisma.spaceMember.findMany({
      where: { userId, space: { deletingAt: null } },
      orderBy: [{ space: { name: "asc" } }, { spaceId: "asc" }],
      select: {
        space: { select: { id: true, name: true, organization: { select: { name: true } } } },
      },
    });
  }

  const ownerOnly = authed.use(async ({ context, next }) => {
    if (!permissionsEnabled(deps)) throw new ORPCError("NOT_FOUND");
    if (!context.sessionId) throw new ORPCError("FORBIDDEN");
    return runAsSystem("administer deployment permissions as the verified Owner", async () => {
      const ownerKind = await requirePermissionsOwner(deps, context.actor);
      return next({ context: { ownerKind } });
    });
  });

  return {
    permissions: {
      current: authed.permissions.current.handler(async ({ context: { actor } }) => {
        if (!permissionsEnabled(deps))
          return {
            enabled: false,
            owner: false,
            canGrantOwner: false,
            allowed: PermissionSchema.options,
          };
        const { ownerKind, profile } = await runAsSystem(
          "read the signed-in user's permissions",
          () => actorPermissions(deps, actor),
        );
        return {
          enabled: true,
          owner: ownerKind !== null,
          canGrantOwner: ownerKind === "configured",
          ...(ownerKind === "configured" && actor.supportAccess
            ? { canManageUserSettings: true as const }
            : {}),
          allowed: PermissionSchema.options.filter(
            (permission) => ownerKind !== null || permits(profile, actor.spaceId, permission),
          ),
        };
      }),
      users: ownerOnly.permissions.users.handler(({ input: { query } }) =>
        deps.prisma.user.findMany({
          where: {
            deactivatedAt: null,
            ...(query
              ? {
                  OR: [
                    { name: { contains: query, mode: "insensitive" as const } },
                    { email: { contains: query, mode: "insensitive" as const } },
                  ],
                }
              : {}),
          },
          orderBy: [{ name: "asc" }, { id: "asc" }],
          take: 50,
          select: { id: true, name: true, email: true },
        }),
      ),
      user: ownerOnly.permissions.user.handler(
        async ({ context: { ownerKind }, input: { userId } }) => {
          const [row, spaces] = await Promise.all([loadUser(userId), memberships(userId)]);
          const owner = configuredOwnerEmail(deps.env, row.email);
          const profile = profileFromRow(userId, row.xoomhqAccessProfile);
          return {
            owner,
            canGrantOwner: ownerKind === "configured",
            profile: {
              ...profile,
              managedSpaceIds: profile.managedSpaceIds.filter((id) =>
                spaces.some(({ space }) => space.id === id),
              ),
            },
            spaces: spaces.map(({ space }) => ({
              id: space.id,
              name: space.name,
              organization: space.organization.name,
            })),
            revision: row.xoomhqAccessUpdatedAt?.toISOString() ?? null,
          };
        },
      ),
      save: ownerOnly.permissions.save.handler(async ({ context: { actor, ownerKind }, input }) => {
        const { userId, profile, revision } = input;
        const [row, spaces] = await Promise.all([loadUser(userId), memberships(userId)]);
        if (configuredOwnerEmail(deps.env, row.email)) {
          throw new ORPCError("FORBIDDEN", { message: "This Owner is managed by the server." });
        }
        if (
          ownerKind !== "configured" &&
          (profile.role === "owner" ||
            profileFromRow(userId, row.xoomhqAccessProfile).role === "owner")
        ) {
          throw new ORPCError("FORBIDDEN", {
            message: "Only a configured Owner can change Owner assignments.",
          });
        }
        if (profile.role === "owner" && !row.emailVerified) {
          throw new ORPCError("BAD_REQUEST", {
            message: "The user must verify their account before becoming an Owner.",
          });
        }
        const spaceIds = new Set(spaces.map(({ space }) => space.id));
        if (
          profile.managedSpaceIds.some((id) => !spaceIds.has(id)) ||
          new Set(profile.managedSpaceIds).size !== profile.managedSpaceIds.length ||
          PermissionSchema.options.some(
            (key) => permissionPolicy[key] === "owner" && profile.tiers[key],
          )
        ) {
          throw new ORPCError("BAD_REQUEST", {
            message: "Invalid Space assignment or permission override.",
          });
        }
        const previous = revision ? new Date(revision) : null;
        const updatedAt = new Date(Math.max(Date.now(), (previous?.getTime() ?? 0) + 1));
        const updated = await deps.prisma.user.updateMany({
          where: { id: userId, deactivatedAt: null, xoomhqAccessUpdatedAt: previous },
          data: { xoomhqAccessProfile: profile, xoomhqAccessUpdatedAt: updatedAt },
        });
        if (!updated.count) {
          throw new ORPCError("CONFLICT", {
            message: "Permissions changed. Reload the user before saving again.",
          });
        }
        await recordAuditEvent({
          action: "access.permissions.changed",
          actor: { type: "user", id: actor.userId },
          spaceId: actor.spaceId,
          target: { type: "user", id: userId },
          metadata: { role: profile.role, managedSpaces: profile.managedSpaceIds.length },
        });
        void deps.events.publishSpaceChange?.(
          accountPreferencesChangesScope(userId),
          "preferences",
        );
        return { revision: updatedAt.toISOString() };
      }),
    },
  };
}
