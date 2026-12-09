import { ORPCError } from "@orpc/server";
import type { RouterDeps } from "../router.js";

type AdminDeps = Pick<RouterDeps, "prisma"> & {
  env: Pick<RouterDeps["env"], "adminEmails" | "supportAdmin">;
};

/** Verified local administrators and the broker-bound support administrator. */
export async function isAdmin(deps: AdminDeps, userId: string): Promise<boolean> {
  const admins = deps.env.adminEmails ?? [];
  const support = deps.env.supportAdmin;
  if (admins.length === 0 && !support) return false;
  const user = await deps.prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, emailVerified: true },
  });
  if (!user?.emailVerified) return false;
  const email = user.email.toLowerCase();
  if (support && email === support.email) return support.verify(userId);
  return admins.includes(email);
}

export async function requireAdmin(deps: AdminDeps, userId: string): Promise<void> {
  if (!(await isAdmin(deps, userId))) throw new ORPCError("FORBIDDEN", { message: "Admins only" });
}
