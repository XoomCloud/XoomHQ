import { ClientError } from "@rakazo/core";
import { bootstrapUserSpace } from "../account/bootstrap-user.js";
import { GUEST_ROLE, LIVE_ORGANIZATION } from "../billing/billing.js";
import type { PrismaClient } from "../database/client.js";
import { Prisma } from "../database/client.js";
import { IsolationError } from "../database/scope.js";
import { withTransactionRetry } from "../database/transaction-retry.js";
import {
  joinOrganizationMember,
  lockOrganizationMembers,
  normalizeEmail,
} from "./organization-members.js";
import { joinSpaceMember } from "./space-members.js";
import { lockOrganizationSpaces, lockSpaceDeletion } from "./spaces.js";

type AccessTarget = { organizationId: string; spaceId: string | null };
const availableTarget: Prisma.SsoAccessGrantWhereInput = {
  organization: LIVE_ORGANIZATION,
  OR: [{ spaceId: null }, { space: { deletingAt: null, pausedAt: null } }],
};

export function pendingSsoAccess(prisma: PrismaClient, target: AccessTarget) {
  return prisma.ssoAccessGrant.findMany({
    where: target,
    select: { id: true, email: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
}

/** The pending exact address is an additional admission path for verified OIDC only. */
export async function hasSsoAccessGrant(prisma: PrismaClient, email: string) {
  return Boolean(
    await prisma.ssoAccessGrant.findFirst({
      where: { email: normalizeEmail(email), ...availableTarget },
      select: { id: true },
    }),
  );
}

async function lockAccessTarget(
  tx: Prisma.TransactionClient,
  { organizationId, spaceId }: AccessTarget,
) {
  await lockOrganizationMembers(tx, organizationId);
  if (spaceId) await lockSpaceDeletion(tx, spaceId);
  else await lockOrganizationSpaces(tx, organizationId);
}

export async function addSsoAccessGrant(
  prisma: PrismaClient,
  target: AccessTarget,
  address: string,
) {
  const email = normalizeEmail(address);
  await prisma.$transaction(async (tx) => {
    await lockAccessTarget(tx, target);
    const organization = await tx.organization.findFirst({
      where: { id: target.organizationId, ...LIVE_ORGANIZATION },
      select: { id: true },
    });
    if (!organization) throw new IsolationError();
    if (
      target.spaceId &&
      !(await tx.space.findFirst({
        where: {
          id: target.spaceId,
          organizationId: target.organizationId,
          deletingAt: null,
          pausedAt: null,
        },
        select: { id: true },
      }))
    )
      throw new IsolationError();
    const user = await tx.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      select: { id: true, deactivatedAt: true },
    });
    if (user?.deactivatedAt) throw new ClientError("BAD_REQUEST", "This account is deactivated.");
    if (user) {
      const existing = target.spaceId
        ? await tx.spaceMember.findUnique({
            where: { spaceId_userId: { spaceId: target.spaceId, userId: user.id } },
            select: { id: true },
          })
        : await tx.member.findFirst({
            where: {
              organizationId: target.organizationId,
              userId: user.id,
              role: { not: GUEST_ROLE },
            },
            select: { id: true },
          });
      if (existing) return;
    }
    const where = { ...target, email };
    if (!(await tx.ssoAccessGrant.findFirst({ where, select: { id: true } }))) {
      await tx.ssoAccessGrant.create({ data: where });
    }
  });
}

export async function cancelSsoAccessGrant(prisma: PrismaClient, target: AccessTarget, id: string) {
  await prisma.$transaction(async (tx) => {
    await lockAccessTarget(tx, target);
    await tx.ssoAccessGrant.deleteMany({ where: { id, ...target } });
  });
}

/** A successful SSO sign-in consumes each grant and creates only the selected membership. */
export async function claimSsoAccessGrants(
  prisma: PrismaClient,
  input: { userId: string; email: string },
) {
  const email = normalizeEmail(input.email);
  const grants = await prisma.ssoAccessGrant.findMany({
    where: { email, ...availableTarget },
    select: { id: true, organizationId: true, spaceId: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  let activeOrganizationId: string | undefined;
  for (const grant of grants) {
    const claimed = await withTransactionRetry(() =>
      prisma.$transaction(
        async (tx) => {
          await lockAccessTarget(tx, grant);
          const current = await tx.ssoAccessGrant.findFirst({
            where: { id: grant.id, email, ...availableTarget },
            select: {
              organizationId: true,
              space: { select: { id: true, organizationId: true, isDefault: true } },
            },
          });
          if (!current) return false;
          const [account] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "user"
        WHERE id = ${input.userId} AND lower(email) = ${email}
          AND "emailVerified" AND "deactivatedAt" IS NULL
        FOR SHARE
      `;
          if (!account) return false;
          const [deleting] = await tx.$queryRaw<{ key: string }[]>`
        SELECT key FROM "leases"
        WHERE key = ${`account-deletion:${input.userId}`} AND "expiresAt" > now()
        FOR SHARE
      `;
          if (deleting) return false;
          if (
            !(await tx.spaceMember.findFirst({
              where: { userId: input.userId },
              select: { id: true },
            }))
          )
            await bootstrapUserSpace(tx, { id: input.userId });
          if (current.space) await joinSpaceMember(tx, current.space, input.userId);
          else {
            const member = await tx.member.findUnique({
              where: {
                organizationId_userId: {
                  organizationId: grant.organizationId,
                  userId: input.userId,
                },
              },
              select: { role: true },
            });
            if (!member || member.role === GUEST_ROLE) {
              await joinOrganizationMember(tx, {
                organizationId: grant.organizationId,
                userId: input.userId,
                role: "member",
              });
            }
          }
          await tx.ssoAccessGrant.delete({ where: { id: grant.id } });
          return true;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ),
    );
    if (claimed) activeOrganizationId ??= grant.organizationId;
  }
  return activeOrganizationId;
}
