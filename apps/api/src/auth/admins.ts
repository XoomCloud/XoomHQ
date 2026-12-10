import { ORPCError } from "@orpc/server";
import { AccessProfileSchema } from "@rakazo/contracts";
import type { RouterDeps } from "../router.js";

type AdminDeps = Pick<RouterDeps, "prisma"> & {
  env: Pick<RouterDeps["env"], "adminEmails" | "supportAdmin">;
};

export function configuredOwnerEmail(env: AdminDeps["env"], email: string) {
  const address = email.toLowerCase();
  return env.supportAdmin
    ? env.supportAdmin.email === address
    : (env.adminEmails ?? []).includes(address);
}

export async function deploymentOwnerKind(deps: AdminDeps, userId: string) {
  const admins = deps.env.adminEmails ?? [];
  const support = deps.env.supportAdmin;
  if (admins.length === 0 && !support) return null;
  const user = await deps.prisma.user.findUnique({
    where: { id: userId },
    select: {
      email: true,
      emailVerified: true,
      deactivatedAt: true,
      xoomhqAccessProfile: true,
    },
  });
  if (!user?.emailVerified || user.deactivatedAt) return null;
  const email = user.email.toLowerCase();
  if (support?.email === email) return (await support.verify(userId)) ? "configured" : null;
  if (configuredOwnerEmail(deps.env, email)) return "configured";
  const profile = AccessProfileSchema.safeParse(user.xoomhqAccessProfile);
  return profile.success && profile.data.role === "owner" ? "assigned" : null;
}

export async function isAdmin(deps: AdminDeps, userId: string): Promise<boolean> {
  return (await deploymentOwnerKind(deps, userId)) !== null;
}

export async function requireAdmin(deps: AdminDeps, userId: string): Promise<void> {
  if (!(await isAdmin(deps, userId))) throw new ORPCError("FORBIDDEN", { message: "Admins only" });
}
