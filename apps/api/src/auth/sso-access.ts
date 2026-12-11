import { ORPCError } from "@orpc/server";
import type { Actor } from "@rakazo/contracts";
import { pendingSsoAccess, runAsSystem } from "@rakazo/db";
import type { RouterDeps } from "../router.js";
import { actorPermissions, requirePermissionsOwner } from "./permissions.js";

export function requireSsoAccessMode(deps: RouterDeps) {
  if (!deps.env?.ssoAccessEnabled) throw new ORPCError("NOT_FOUND");
}

export function requireLinkInvitationMode(deps: RouterDeps) {
  if (deps.env?.ssoAccessEnabled) {
    throw new ORPCError("FORBIDDEN", { message: "Use Add User to grant access by SSO." });
  }
}

export function assertSsoUserEmail(deps: RouterDeps, address: string) {
  if (address.trim().toLowerCase() === deps.env.supportAdmin?.email) {
    throw new ORPCError("BAD_REQUEST", {
      message: "The support account uses its dedicated sign-in.",
    });
  }
}

export function requireMemberRemovalOwner(deps: RouterDeps, actor: Actor) {
  return runAsSystem("authorize an SSO deployment Owner to remove users", () =>
    requirePermissionsOwner(deps, actor),
  );
}

export async function ssoMemberAccess(
  deps: RouterDeps,
  actor: Actor,
  target: { organizationId: string; spaceId: string | null },
  mayAdd: boolean,
) {
  if (!deps.env?.ssoAccessEnabled) return undefined;
  return runAsSystem("read SSO access for the selected membership scope", async () => {
    const { ownerKind } = await actorPermissions(deps, actor);
    const canDelete = ownerKind !== null;
    const canAdd = mayAdd || canDelete;
    return {
      canAdd,
      canDelete,
      pending: canAdd ? await pendingSsoAccess(deps.prisma, target) : [],
    };
  });
}
