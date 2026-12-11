import type { AnyRouter } from "@orpc/server";
import { call, getRouter, isProcedure, ORPCError } from "@orpc/server";
import { supportSettingsProcedures } from "@rakazo/contracts";
import { recordAuditEvent, requireMembership, runAsSystem } from "@rakazo/db";
import * as z from "zod";
import type { RouterContext } from "../routes/context.js";
import { requirePermissionsOwner } from "./permissions.js";
import { prepareSupportModelSignIn } from "./support-model-sign-in.js";

const botChoices = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    archivedAt: z.string().nullable().optional(),
  }),
);
const appChoices = z.array(
  z.object({ id: z.string(), name: z.string(), allBots: z.boolean().optional() }),
);

/** Only these existing settings procedures can be called without the subject's own session. */
export function supportSettingsRoutes({ deps, authed }: RouterContext, routes: AnyRouter) {
  return {
    supportSettings: {
      execute: authed.supportSettings.execute.handler(async ({ context, input }) => {
        const { actor: operator, sessionId, signal } = context;
        if (!sessionId || !operator.supportAccess) throw new ORPCError("FORBIDDEN");

        const subject = await runAsSystem(
          "authorize support to edit a signed-in user's settings",
          async () => {
            if ((await requirePermissionsOwner(deps, operator)) !== "configured")
              throw new ORPCError("FORBIDDEN");
            const membership = await deps.prisma.spaceMember.findFirst({
              where: {
                userId: input.userId,
                spaceId: input.spaceId,
                space: { deletingAt: null },
                member: { user: { emailVerified: true, deactivatedAt: null } },
              },
              select: {
                organizationId: true,
                member: { select: { user: { select: { id: true, email: true } } } },
              },
            });
            if (!membership) throw new ORPCError("NOT_FOUND");
            return {
              actor: await requireMembership(deps.prisma, membership.member.user, input.spaceId),
              organizationId: membership.organizationId,
            };
          },
        );

        const path = input.procedure.split("/");
        const procedure = getRouter(routes, path);
        if (!isProcedure(procedure)) throw new ORPCError("NOT_FOUND");
        if (
          input.procedure === "spaceSettings/setOverride" &&
          typeof input.input === "object" &&
          input.input !== null &&
          "setting" in input.input &&
          input.input.setting === "credentials"
        )
          throw new ORPCError("FORBIDDEN");

        const signIn = prepareSupportModelSignIn(
          input.procedure,
          input.input,
          [sessionId, operator.userId, subject.actor.userId, subject.actor.spaceId],
          deps.env?.supportModelSignInKey,
        );
        const write = supportSettingsProcedures[input.procedure] === "write";
        if (write) await audit("support.user_settings.change_requested");
        const output = await call(procedure, signIn?.input ?? input.input, {
          path,
          signal,
          context: { actor: subject.actor, signal, supportSettingsProcedure: input.procedure },
        });
        if (write) await audit("support.user_settings.changed");
        if (input.procedure === "bots/list") return botChoices.parse(output);
        if (input.procedure === "mcp/servers/list") return appChoices.parse(output);
        return signIn?.output ? signIn.output(output) : output;

        function audit(action: string) {
          return runAsSystem("attribute the settings change to the support operator", () =>
            recordAuditEvent({
              action,
              actor: { type: "user", id: operator.userId },
              organizationId: subject.organizationId,
              spaceId: subject.actor.spaceId,
              target: { type: "user", id: subject.actor.userId },
              metadata: { procedure: input.procedure },
            }),
          );
        }
      }),
    },
  };
}
