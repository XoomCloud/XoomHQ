import { ORPCError } from "@orpc/server";
import { PermissionSchema, permissionPolicy, permits } from "@rakazo/contracts";
import { accountPreferencesChangesScope, recordAuditEvent, runAsSystem } from "@rakazo/db";
import {
  actorPermissions,
  isPermissionsOwner,
  permissionsEnabled,
  profileFromRow,
  requirePermissionsOwner,
} from "../auth/permissions.js";
import type { RouterContext } from "./context.js";

export function permissionsRoutes({ deps, authed }: RouterContext) {
  async function loadUser(userId: string) {
    const row = await deps.prisma.user.findFirst({
      where: { id: userId, deactivatedAt: null },
      select: { email: true, xoomhqAccessProfile: true, xoomhqAccessUpdatedAt: true },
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
      await requirePermissionsOwner(deps, context.actor);
      return next();
    });
  });

  return {
    permissions: {
      current: authed.permissions.current.handler(async ({ context: { actor } }) => {
        if (!permissionsEnabled(deps))
          return { enabled: false, owner: false, allowed: PermissionSchema.options };
        const { owner, profile } = await runAsSystem("read the signed-in user's permissions", () =>
          actorPermissions(deps, actor),
        );
        return {
          enabled: true,
          owner,
          allowed: PermissionSchema.options.filter(
            (permission) => owner || permits(profile, actor.spaceId, permission),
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
      user: ownerOnly.permissions.user.handler(async ({ input: { userId } }) => {
        const [row, spaces] = await Promise.all([loadUser(userId), memberships(userId)]);
        return {
          owner: await isPermissionsOwner(deps, { userId, email: row.email }),
          profile: profileFromRow(userId, row.xoomhqAccessProfile),
          spaces: spaces.map(({ space }) => ({
            id: space.id,
            name: space.name,
            organization: space.organization.name,
          })),
          revision: row.xoomhqAccessUpdatedAt?.toISOString() ?? null,
        };
      }),
      save: ownerOnly.permissions.save.handler(async ({ context: { actor }, input }) => {
        const { userId, profile, revision } = input;
        const [row, spaces] = await Promise.all([loadUser(userId), memberships(userId)]);
        if (await isPermissionsOwner(deps, { userId, email: row.email })) {
          throw new ORPCError("FORBIDDEN", { message: "The Owner role is managed by the server." });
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
