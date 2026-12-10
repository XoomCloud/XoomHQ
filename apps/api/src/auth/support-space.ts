import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@rakazo/db";
import {
  GUEST_ROLE,
  LIVE_ORGANIZATION,
  lockSpaceDeletion,
  recordAuditEvent,
  runAsSystem,
  SUPPORT_SPACE_ROLE,
} from "@rakazo/db";

/** Only called for the configured Support SSO identity after verifying its broker account. */
export async function openSupportSpace(prisma: PrismaClient, userId: string, spaceId: string) {
  const opened = await runAsSystem("open the verified support user's selected Space", () =>
    prisma.$transaction(async (tx) => {
      await lockSpaceDeletion(tx, spaceId);
      const space = await tx.space.findFirst({
        where: { id: spaceId, deletingAt: null, organization: LIVE_ORGANIZATION },
        select: { id: true, name: true, organizationId: true, isDefault: true },
      });
      if (!space) return null;
      const createdAt = new Date();
      const memberId = randomUUID();
      const member = await tx.member.createMany({
        data: {
          id: memberId,
          userId,
          organizationId: space.organizationId,
          role: GUEST_ROLE,
          createdAt,
        },
        skipDuplicates: true,
      });
      if (member.count) {
        // The organization trigger also seeds its default Space. Only the selected Space is open.
        const where = { id: `default-space-member:${memberId}`, userId };
        if (space.isDefault) {
          const updated = await tx.spaceMember.updateMany({
            where,
            data: { role: SUPPORT_SPACE_ROLE },
          });
          if (updated.count) return { space, granted: true };
        } else {
          await tx.spaceMember.deleteMany({ where });
        }
      }
      const granted = await tx.spaceMember.createMany({
        data: {
          id: randomUUID(),
          userId,
          spaceId,
          organizationId: space.organizationId,
          role: SUPPORT_SPACE_ROLE,
          createdAt,
        },
        skipDuplicates: true,
      });
      return { space, granted: granted.count > 0 };
    }),
  );
  if (!opened) return false;
  if (opened.granted) {
    await recordAuditEvent({
      action: "space.support.opened",
      actor: { type: "user", id: userId },
      spaceId,
      target: { type: "space", id: spaceId, label: opened.space.name },
    });
  }
  return true;
}
