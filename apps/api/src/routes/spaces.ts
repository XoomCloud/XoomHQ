import { ORPCError } from "@orpc/server";
import { spaceInvitationEmail } from "@rakazo/auth";
import type { Actor, SpaceNavigation } from "@rakazo/contracts";
import { permits } from "@rakazo/contracts";
import { accountDisplay } from "@rakazo/core";
import type { createGroupRepos, createRepos, PrismaClient } from "@rakazo/db";
import {
  acceptSpaceInvite,
  accountPreferencesChangesScope,
  addSpaceMember,
  addSsoAccessGrant,
  assertSpaceNotPaused,
  cancelSpaceInvites,
  cancelSsoAccessGrant,
  createExternalConversationRepos,
  createSpaceForMember,
  createSpaceInvite,
  fallbackSpaceForMember,
  GUEST_ROLE,
  homeOrganizationId,
  IsolationError,
  isOwnerRole,
  LIVE_ORGANIZATION,
  leaveSpace,
  listSpaceMembers,
  lockSpaceDeletion,
  previewSpaceInvite,
  recordAuditEvent,
  removeSpaceMember,
  renameSpaceForMember,
  requireSpaceOwner,
  runAsSystem,
  runAsTenant,
  SPACE_DELETION_CLAIM_TIMEOUT_MS,
  SpaceNotFoundError,
  SUPPORT_SPACE_ROLE,
  setSpaceSettingOverride,
  spaceMembershipRole,
  spaceSettingOverrides,
} from "@rakazo/db";
import { hasChatHistory } from "../account/first-bot.js";
import {
  actorPermissions,
  permissionsEnabled,
  requirePermissionsOwner,
} from "../auth/permissions.js";
import {
  assertSsoUserEmail,
  requireLinkInvitationMode,
  requireMemberRemovalOwner,
  requireSsoAccessMode,
  ssoMemberAccess,
} from "../auth/sso-access.js";
import { openSupportSpace } from "../auth/support-space.js";
import { otherSpaceOfBot, otherSpaceOfGroup } from "../bots/bot-space.js";
import { invitationRecipientKey, sendInvitationEmail } from "../email/invitation-email.js";
import type { RouterDeps } from "../router.js";
import { listRoutinesDto } from "../routines/routines.js";
import { deleteSpaceWithContent } from "../spaces/space-deletion.js";
import { afterSpaceDeparture } from "../spaces/space-departure.js";
import { threadSnapshot } from "../threads/thread-snapshot.js";
import { resolveThreadTarget } from "../threads/thread-target.js";
import type { RouterContext } from "./context.js";
import { meDto } from "./shared.js";

/**
 * Runs `fn` scoped to another of the actor's Spaces. Membership is checked first,
 * so a client-supplied Space id never opens that Space's rows on its own.
 */
async function asMemberOf<T>(
  prisma: PrismaClient,
  actor: Actor,
  spaceId: string,
  fn: () => Promise<T>,
): Promise<T> {
  const member = await prisma.spaceMember.findFirst({
    where: { spaceId, userId: actor.userId, ...spaceMembershipRole(actor) },
    select: { id: true },
  });
  if (!member && !(actor.supportAccess && (await openSupportSpace(prisma, actor.userId, spaceId))))
    throw new SpaceNotFoundError();
  await assertSpaceNotPaused(prisma, spaceId);
  return runAsTenant({ spaceId, userId: actor.userId }, fn);
}

export function spacesRoutes(ctx: RouterContext) {
  const { deps, repos, groupRepos, authed } = ctx;
  const matrixEnabled = permissionsEnabled(deps);
  // The authenticated middleware has already checked each mutation against the named Space.
  const memberManagement = (actor: Actor, spaceId: string) => ({
    spaceId,
    userId: actor.userId,
    canManage: matrixEnabled,
    supportAccess: actor.supportAccess,
  });
  async function spaceAccessTarget(spaceId: string) {
    const { organizationId } = await deps.prisma.space.findUniqueOrThrow({
      where: { id: spaceId },
      select: { organizationId: true },
    });
    return { organizationId, spaceId };
  }
  return {
    spaceSettings: {
      defaultModel: authed.spaceSettings.defaultModel.handler(({ context: { actor, sessionId } }) =>
        runAsSystem("read the Space model settings as a deployment Owner", async () => {
          if (!sessionId) throw new ORPCError("FORBIDDEN");
          await requirePermissionsOwner(deps, actor);
          const space = await deps.prisma.space.findFirst({
            where: { id: actor.spaceId, deletingAt: null, organization: LIVE_ORGANIZATION },
            select: {
              defaultModelConnectionId: true,
              organization: {
                select: {
                  modelConnections: {
                    select: { id: true, label: true, modelId: true },
                    orderBy: [{ label: "asc" }, { id: "asc" }],
                  },
                },
              },
            },
          });
          if (!space) throw new SpaceNotFoundError();
          return {
            id: space.defaultModelConnectionId,
            connections: space.organization.modelConnections,
          };
        }),
      ),
      setDefaultModel: authed.spaceSettings.setDefaultModel.handler(
        async ({ context: { actor, sessionId }, input }) => {
          if (!sessionId) throw new ORPCError("FORBIDDEN");
          const organizationId = await runAsSystem(
            "set the Space model as a deployment Owner",
            async () => {
              await requirePermissionsOwner(deps, actor);
              return deps.prisma.$transaction(async (tx) => {
                await lockSpaceDeletion(tx, actor.spaceId);
                const space = await tx.space.findFirst({
                  where: { id: actor.spaceId, deletingAt: null, organization: LIVE_ORGANIZATION },
                  select: { organizationId: true },
                });
                if (!space) throw new SpaceNotFoundError();
                if (
                  input.id &&
                  !(await tx.organizationModelConnection.findFirst({
                    where: { id: input.id, organizationId: space.organizationId },
                    select: { id: true },
                  }))
                ) {
                  throw new ORPCError("NOT_FOUND", {
                    message: "Organization model connection not found.",
                  });
                }
                await tx.space.update({
                  where: { id: actor.spaceId },
                  data: { defaultModelConnectionId: input.id },
                });
                return space.organizationId;
              });
            },
          );
          await recordAuditEvent({
            action: "space.model.changed",
            actor: { type: "user", id: actor.userId },
            spaceId: actor.spaceId,
            organizationId,
            target: { type: "space", id: actor.spaceId },
            metadata: { connectionId: input.id },
          });
          await deps.events.publishOrganizationChange?.(organizationId);
          return { ok: true as const };
        },
      ),
      overrides: authed.spaceSettings.overrides.handler(({ context }) =>
        spaceSettingOverrides(deps.prisma, context.actor),
      ),
      setOverride: authed.spaceSettings.setOverride.handler(async ({ context, input }) => {
        const updated = await setSpaceSettingOverride(
          deps.prisma,
          context.actor,
          input.setting,
          input.enabled,
        );
        if (input.setting === "confirmations") {
          await deps.events.publishSpaceChange?.(
            accountPreferencesChangesScope(context.actor.userId),
            "preferences",
          );
        }
        return updated;
      }),
    },
    spaces: {
      list: authed.spaces.list.handler(async ({ context }) =>
        spaceNavigationDto(deps, context.actor, repos, groupRepos),
      ),
      // Seeds a Space whose id does not exist yet; the member limit is checked inside.
      create: authed.spaces.create.handler(({ context, input }) =>
        runAsSystem("create a Space for its member", async () => {
          const space = await createSpaceForMember(deps.prisma, {
            currentSpaceId: context.actor.spaceId,
            userId: context.actor.userId,
            name: input.name,
          });
          await recordAuditEvent({
            action: "space.created",
            actor: { type: "user", id: context.actor.userId },
            spaceId: space.id,
            target: { type: "space", id: space.id, label: space.name },
          });
          return {
            id: space.id,
            name: space.name,
            isDefault: false,
            hasContent: false,
            canRename: true,
            canDelete: true,
            botCount: 0,
            bots: [],
            groups: [],
            externalConversations: [],
            botSections: [],
          };
        }),
      ),
      // Renames another of the member's Spaces; membership is checked inside.
      rename: authed.spaces.rename.handler(({ context, input }) =>
        asMemberOf(deps.prisma, context.actor, input.spaceId, async () => {
          const renamed = await renameSpaceForMember(deps.prisma, {
            currentSpaceId: context.actor.spaceId,
            userId: context.actor.userId,
            spaceId: input.spaceId,
            name: input.name,
            canManage: matrixEnabled,
          });
          await recordAuditEvent({
            action: "space.renamed",
            actor: { type: "user", id: context.actor.userId },
            spaceId: renamed.id,
            target: { type: "space", id: renamed.id, label: renamed.name },
          });
          return renamed;
        }),
      ),
      // Acts on the Space being deleted, not the current one, so its teardown sees
      // that Space's rows. Ownership is checked inside.
      remove: authed.spaces.remove.handler(({ context, input }) =>
        asMemberOf(deps.prisma, context.actor, input.spaceId, async () => {
          const space = await deps.prisma.space.findUnique({
            where: { id: input.spaceId },
            select: { organizationId: true, name: true },
          });
          const { activeSpaceId } = await deleteSpaceWithContent(
            deps,
            context.actor,
            input.spaceId,
            context.signal,
            matrixEnabled,
          );
          if (space) {
            await recordAuditEvent({
              action: "space.deleted",
              actor: { type: "user", id: context.actor.userId },
              spaceId: input.spaceId,
              organizationId: space.organizationId,
              spaceName: space.name,
              target: { type: "space", id: input.spaceId, label: space.name },
            });
          }
          return { ok: true as const, activeSpaceId };
        }),
      ),
      members: {
        list: authed.spaces.members.list.handler(({ context, input }) =>
          asMemberOf(deps.prisma, context.actor, input.spaceId, async () => {
            const access = matrixEnabled
              ? await runAsSystem("read Space invitation permissions", () =>
                  actorPermissions(deps, context.actor),
                )
              : null;
            const listed = await listSpaceMembers(deps.prisma, {
              ...memberManagement(context.actor, input.spaceId),
              canManage: access
                ? access.ownerKind !== null ||
                  permits(access.profile, input.spaceId, "spaceMembers")
                : undefined,
            });
            const ssoAccess = deps.env?.ssoAccessEnabled
              ? await ssoMemberAccess(
                  deps,
                  context.actor,
                  await spaceAccessTarget(input.spaceId),
                  listed.canManage,
                )
              : undefined;
            return {
              ...listed,
              openInvites: ssoAccess ? 0 : listed.openInvites,
              canRemoveMembers: access ? access.ownerKind !== null : undefined,
              ssoAccess,
            };
          }),
        ),
        addUser: authed.spaces.members.addUser.handler(({ context, input }) =>
          asMemberOf(deps.prisma, context.actor, input.spaceId, async () => {
            requireSsoAccessMode(deps);
            assertSsoUserEmail(deps, input.email);
            await requireSpaceOwner(deps.prisma, memberManagement(context.actor, input.spaceId));
            const target = await spaceAccessTarget(input.spaceId);
            await addSsoAccessGrant(deps.prisma, target, input.email);
            await recordAuditEvent({
              action: "space.sso_access.added",
              actor: { type: "user", id: context.actor.userId },
              spaceId: input.spaceId,
            });
            return { ok: true as const };
          }),
        ),
        cancelSsoAccess: authed.spaces.members.cancelSsoAccess.handler(({ context, input }) =>
          asMemberOf(deps.prisma, context.actor, input.spaceId, async () => {
            requireSsoAccessMode(deps);
            await requireMemberRemovalOwner(deps, context.actor);
            await cancelSsoAccessGrant(
              deps.prisma,
              await spaceAccessTarget(input.spaceId),
              input.grantId,
            );
            await recordAuditEvent({
              action: "space.sso_access.removed",
              actor: { type: "user", id: context.actor.userId },
              spaceId: input.spaceId,
            });
            return { ok: true as const };
          }),
        ),
        add: authed.spaces.members.add.handler(({ context, input }) =>
          asMemberOf(deps.prisma, context.actor, input.spaceId, async () => {
            const added = await addSpaceMember(deps.prisma, {
              ...memberManagement(context.actor, input.spaceId),
              memberUserId: input.userId,
            });
            if (added)
              await recordAuditEvent({
                action: "space.member.added",
                actor: { type: "user", id: context.actor.userId },
                spaceId: input.spaceId,
                target: { type: "user", id: input.userId },
              });
            return { ok: true as const };
          }),
        ),
        remove: authed.spaces.members.remove.handler(({ context, input }) =>
          asMemberOf(deps.prisma, context.actor, input.spaceId, async () => {
            if (deps.env?.ssoAccessEnabled) await requireMemberRemovalOwner(deps, context.actor);
            const departure = await removeSpaceMember(deps.prisma, {
              ...memberManagement(context.actor, input.spaceId),
              memberUserId: input.userId,
            });
            await recordAuditEvent({
              action: "space.member.removed",
              actor: { type: "user", id: context.actor.userId },
              spaceId: input.spaceId,
              target: { type: "user", id: input.userId },
            });
            await afterSpaceDeparture(
              deps,
              { spaceId: input.spaceId, userId: context.actor.userId },
              departure,
              input.userId,
            );
            return { ok: true as const };
          }),
        ),
        leave: authed.spaces.members.leave.handler(({ context, input }) =>
          asMemberOf(deps.prisma, context.actor, input.spaceId, async () => {
            const departure = await leaveSpace(deps.prisma, {
              spaceId: input.spaceId,
              userId: context.actor.userId,
            });
            await recordAuditEvent({
              action: "space.member.left",
              actor: { type: "user", id: context.actor.userId },
              spaceId: input.spaceId,
            });
            await afterSpaceDeparture(
              deps,
              { spaceId: input.spaceId, userId: context.actor.userId },
              departure,
            );
            const activeSpaceId =
              input.spaceId === context.actor.spaceId
                ? await fallbackSpaceForMember(deps.prisma, context.actor.userId)
                : context.actor.spaceId;
            if (!activeSpaceId) throw new ORPCError("NOT_FOUND");
            return { ok: true as const, activeSpaceId };
          }),
        ),
      },
      invites: {
        // The Space's scope cannot read the email security limits or the invitee's language.
        create: authed.spaces.invites.create.handler(({ context, input }) =>
          asMemberOf(deps.prisma, context.actor, input.spaceId, () =>
            runAsSystem("invite someone to a Space", async () => {
              requireLinkInvitationMode(deps);
              const invite = await createSpaceInvite(deps.prisma, {
                ...memberManagement(context.actor, input.spaceId),
                ...(input.email
                  ? {
                      email: {
                        address: input.email,
                        sendsEmail: Boolean(deps.email),
                        recipientKey: invitationRecipientKey(deps),
                      },
                    }
                  : {}),
              });
              await recordAuditEvent({
                action: "space.invite.created",
                actor: { type: "user", id: context.actor.userId },
                spaceId: input.spaceId,
              });
              const url = new URL(`/invite/${invite.token}`, deps.env.webOrigin).toString();
              const { email } = invite;
              const emailed = email
                ? await sendInvitationEmail(deps, context.actor.userId, email.to, (locale) =>
                    spaceInvitationEmail(email.to, { ...email, url }, locale),
                  )
                : false;
              return {
                url,
                expiresAt: invite.expiresAt.toISOString(),
                ...(input.email ? { emailed } : {}),
              };
            }),
          ),
        ),
        // The invitee is not a member yet, so these look the Space up by the link alone.
        preview: authed.spaces.invites.preview.handler(({ context, input }) =>
          previewSpaceInvite(deps.prisma, {
            token: input.token,
            userId: context.actor.userId,
          }),
        ),
        accept: authed.spaces.invites.accept.handler(async ({ context, input }) => {
          requireLinkInvitationMode(deps);
          const accepted = await acceptSpaceInvite(deps.prisma, {
            token: input.token,
            userId: context.actor.userId,
          });
          if (accepted.joined) {
            await recordAuditEvent({
              action: "space.member.joined",
              actor: { type: "user", id: context.actor.userId },
              spaceId: accepted.spaceId,
            });
          }
          return { spaceId: accepted.spaceId };
        }),
        cancel: authed.spaces.invites.cancel.handler(({ context, input }) =>
          asMemberOf(deps.prisma, context.actor, input.spaceId, async () => {
            await cancelSpaceInvites(deps.prisma, {
              ...memberManagement(context.actor, input.spaceId),
            });
            await recordAuditEvent({
              action: "space.invites.cancelled",
              actor: { type: "user", id: context.actor.userId },
              spaceId: input.spaceId,
            });
            return { ok: true as const };
          }),
        ),
      },
    },
    bootstrap: authed.bootstrap.handler(async ({ context, input }) => {
      const actor = context.actor;
      const [me, navigation, archivedBots, archivedGroups] = await Promise.all([
        meDto(deps, actor),
        spaceNavigationDto(deps, actor, repos, groupRepos),
        repos.listBots(actor, { archived: true }),
        groupRepos.listGroups(actor, { archived: true }),
      ]);
      const { bots, groups, botSections } = navigation.current;
      const requested = bots.find((bot) => bot.id === input.botId);
      const botSpaceId =
        input.botId && !requested
          ? await otherSpaceOfBot(deps.prisma, actor, input.botId)
          : undefined;
      const groupSpaceId =
        input.groupId && !groups.some((group) => group.id === input.groupId)
          ? await otherSpaceOfGroup(deps.prisma, actor, input.groupId)
          : undefined;
      const active = requested ?? bots[0];
      const [thread, routines] = active
        ? await Promise.all([
            resolveThreadTarget(deps.prisma, actor, { botId: active.id }).then((target) =>
              threadSnapshot(deps, target, actor.userId),
            ),
            listRoutinesDto(deps, actor, active.id),
          ])
        : [null, []];
      return {
        me,
        bots,
        groups,
        botSections,
        archivedBots,
        archivedGroups,
        thread,
        routines,
        spaces: navigation.spaces,
        firstBotDue: navigation.firstBotDue,
        ...(botSpaceId ? { botSpaceId } : {}),
        ...(groupSpaceId ? { groupSpaceId } : {}),
      };
    }),
  };
}

// Lists every Space the member belongs to, with each one's bots and threads, so it
// reads across Spaces. Every query below is limited to the member's Spaces.
function spaceNavigationDto(
  deps: RouterDeps,
  actor: Actor,
  repos: ReturnType<typeof createRepos>,
  groupRepos: ReturnType<typeof createGroupRepos>,
): Promise<SpaceNavigation> {
  return runAsSystem("space navigation across the member's Spaces", () =>
    memberSpaceNavigation(deps, actor, repos, groupRepos),
  );
}

async function memberSpaceNavigation(
  deps: RouterDeps,
  actor: Actor,
  repos: ReturnType<typeof createRepos>,
  groupRepos: ReturnType<typeof createGroupRepos>,
): Promise<SpaceNavigation> {
  // The member's own organization, plus every Space shared with them from someone else's.
  const organizationId = await homeOrganizationId(deps.prisma, actor);
  const memberships = actor.supportAccess
    ? (
        await deps.prisma.space.findMany({
          where: { deletingAt: null, organization: LIVE_ORGANIZATION },
          select: {
            id: true,
            name: true,
            isDefault: true,
            deletingAt: true,
            memberships: { where: { userId: actor.userId }, select: { role: true } },
          },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        })
      ).map(({ id, memberships, ...space }) => ({
        spaceId: id,
        role: memberships[0]?.role ?? SUPPORT_SPACE_ROLE,
        space,
      }))
    : await deps.prisma.spaceMember.findMany({
        where: {
          userId: actor.userId,
          OR: [{ organizationId }, { member: { role: GUEST_ROLE } }],
          ...spaceMembershipRole(),
        },
        select: {
          spaceId: true,
          role: true,
          space: {
            select: {
              name: true,
              isDefault: true,
              deletingAt: true,
            },
          },
        },
        orderBy: { createdAt: "asc" },
      });
  const spaceIds = memberships.map((membership) => membership.spaceId);
  const access = permissionsEnabled(deps) ? await actorPermissions(deps, actor) : null;
  const admin = Boolean(access?.ownerKind);
  const owners = admin
    ? await deps.prisma.spaceMember.findMany({
        where: { spaceId: { in: spaceIds }, role: { contains: "owner" } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          spaceId: true,
          role: true,
          member: { select: { user: { select: { name: true, email: true } } } },
        },
      })
    : [];
  const ownerLabels = new Map<string, string>();
  for (const { spaceId, role, member } of owners) {
    if (isOwnerRole(role) && !ownerLabels.has(spaceId)) {
      ownerLabels.set(spaceId, accountDisplay(member.user, "").label);
    }
  }
  const inactiveSpaceIds = spaceIds.filter((spaceId) => spaceId !== actor.spaceId);
  const [
    currentBots,
    currentGroups,
    inactiveBots,
    inactiveGroups,
    botSections,
    externalConversations,
    contentBots,
    contentGroups,
    deletedBots,
    guestSpaces,
    memberCounts,
  ] = await Promise.all([
    repos.listBots(actor),
    groupRepos.listGroups(actor),
    repos.listSpaceBotsForSpaces(inactiveSpaceIds, actor.userId),
    groupRepos.listSpaceGroupsForSpaces(inactiveSpaceIds, actor.userId),
    repos.listBotSectionsForSpaces(spaceIds),
    createExternalConversationRepos(deps.prisma).listForSpaces(spaceIds, actor.userId),
    // Active-only navigation lists miss archived content in other spaces; count any
    // bot/group in the actor's spaces (including another member's) so a shared
    // non-empty space cannot look empty for onboarding redirects.
    deps.prisma.bot.groupBy({
      by: ["spaceId"],
      where: { spaceId: { in: spaceIds } },
      _count: { _all: true },
    }),
    deps.prisma.chatGroup.findMany({
      where: { spaceId: { in: spaceIds } },
      select: { spaceId: true },
      distinct: ["spaceId"],
    }),
    // A Space whose bots were all deleted was used, so it is not sent back to onboarding.
    deps.prisma.botDeletion.groupBy({
      by: ["spaceId"],
      where: { spaceId: { in: spaceIds } },
    }),
    // Spaces someone from outside their organization belongs to, marked so nobody shares
    // there unaware.
    deps.prisma.spaceMember.findMany({
      where: { spaceId: { in: spaceIds }, member: { role: GUEST_ROLE }, ...spaceMembershipRole() },
      select: { spaceId: true },
      distinct: ["spaceId"],
    }),
    deps.prisma.spaceMember.groupBy({
      by: ["spaceId"],
      where: { spaceId: { in: spaceIds }, ...spaceMembershipRole() },
      _count: { _all: true },
    }),
  ]);
  const withGuests = new Set(guestSpaces.map((row) => row.spaceId));
  const spaceMemberCounts = new Map(memberCounts.map((row) => [row.spaceId, row._count._all]));
  const botCounts = new Map(contentBots.map((row) => [row.spaceId, row._count._all]));
  const spacesWithContent = new Set([
    ...contentBots.map((row) => row.spaceId),
    ...contentGroups.map((row) => row.spaceId),
    ...deletedBots.map((row) => row.spaceId),
  ]);
  const currentMembership = memberships.find((membership) => membership.spaceId === actor.spaceId);
  if (!currentMembership) throw new IsolationError();
  const botsBySpace = partitionBySpace([...currentBots, ...inactiveBots]);
  const groupsBySpace = partitionBySpace([...currentGroups, ...inactiveGroups]);
  const sectionsBySpace = partitionBySpace(botSections);
  const botsFor = (spaceId: string) => botsBySpace.get(spaceId) ?? [];
  const groupsFor = (spaceId: string) => groupsBySpace.get(spaceId) ?? [];
  const sectionsFor = (spaceId: string) => sectionsBySpace.get(spaceId) ?? [];
  const staleClaimBefore = new Date(Date.now() - SPACE_DELETION_CLAIM_TIMEOUT_MS);

  // Only an account with nothing in sight is worth the wider look at its own Spaces.
  const firstBotDue = spacesWithContent.size === 0 && !(await hasChatHistory(deps.prisma, actor));

  return {
    firstBotDue,
    current: {
      id: actor.spaceId,
      name: currentMembership.space.name,
      bots: currentBots,
      groups: currentGroups,
      externalConversations: externalConversations.filter(
        (conversation) => conversation.spaceId === actor.spaceId,
      ),
      botSections: sectionsFor(actor.spaceId),
    },
    spaces: memberships.map((membership) => {
      const spaceBots = botsFor(membership.spaceId);
      const spaceGroups = groupsFor(membership.spaceId);
      const owner = isOwnerRole(membership.role);
      const canManage =
        admin || Boolean(access && permits(access.profile, membership.spaceId, "spaceSettings"));
      return {
        id: membership.spaceId,
        name: membership.space.name,
        // Another person's default Space is not this member's default.
        isDefault: membership.space.isDefault && owner,
        hasContent: spacesWithContent.has(membership.spaceId),
        shared: (spaceMemberCounts.get(membership.spaceId) ?? 0) > 1,
        hasGuests: withGuests.has(membership.spaceId),
        botCount: botCounts.get(membership.spaceId) ?? 0,
        ownerLabel: ownerLabels.get(membership.spaceId),
        canManageModel: admin && membership.space.deletingAt === null,
        canRename: (access ? canManage : owner) && membership.space.deletingAt === null,
        canDelete:
          (access ? admin : owner) &&
          !membership.space.isDefault &&
          (admin || memberships.length > 1) &&
          (membership.space.deletingAt === null || membership.space.deletingAt < staleClaimBefore),
        bots: spaceBots.map((bot) => ({
          id: bot.id,
          parentBotId: bot.parentBotId,
          spaceId: bot.spaceId,
          name: bot.name,
          title: "",
          color: bot.color,
          avatarSet: bot.avatarSet,
          notifyOnFinish: bot.notifyOnFinish,
          pinned: bot.pinned,
          sectionId: bot.sectionId,
          unread: bot.unread,
          snoozedUntil: bot.snoozedUntil,
          preview: bot.preview,
          status: bot.status,
          threadStatus: bot.threadStatus,
          runErrorId: bot.runErrorId,
          updatedAt: bot.updatedAt,
        })),
        groups: spaceGroups.map((group) => ({
          id: group.id,
          spaceId: group.spaceId,
          name: group.name,
          pinned: group.pinned,
          sectionId: group.sectionId,
          members: group.members,
          preview: group.preview,
          unread: group.unread,
          snoozedUntil: group.snoozedUntil,
          updatedAt: group.updatedAt,
        })),
        externalConversations: externalConversations.filter(
          (conversation) => conversation.spaceId === membership.spaceId,
        ),
        botSections: sectionsFor(membership.spaceId),
      };
    }),
  };
}

function partitionBySpace<T extends { spaceId: string }>(rows: T[]): Map<string, T[]> {
  const partitioned = new Map<string, T[]>();
  for (const row of rows) {
    const spaceRows = partitioned.get(row.spaceId) ?? [];
    spaceRows.push(row);
    partitioned.set(row.spaceId, spaceRows);
  }
  return partitioned;
}
