import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id } from "../ids.js";

export const supportSettingsProcedures = {
  "models/role": "read",
  "models/forRole": "read",
  "models/credentials": "read",
  "models/list": "read",
  "models/beginOAuth": "write",
  "models/completeOAuth": "read",
  "models/submitOAuthCode": "write",
  "models/finishOAuth": "write",
  "models/cancelOAuth": "write",
  "models/organizationConnections/available": "read",
  "models/organizationConnections/select": "write",
  "models/setRole": "write",
  "spaceSettings/overrides": "read",
  "spaceSettings/setOverride": "write",
  "approvalRules/list": "read",
  "approvalRules/set": "write",
  "approvalRules/remove": "write",
  "autoReview/get": "read",
  "autoReview/set": "write",
  "memory/providers": "read",
  "memory/providerConfig": "read",
  "memory/connectProvider": "write",
  "memory/updateProvider": "write",
  "memory/setDefaultScope": "write",
  "memory/disconnectProvider": "write",
  "voice/catalog": "read",
  "voice/credentials": "read",
  "voice/voices": "read",
  "voice/models": "read",
  "voice/setVoice": "write",
  "voice/setSpeechModel": "write",
  "bots/list": "read",
  "mcp/servers/list": "read",
  "mcp/assignments/list": "read",
  "mcp/assignments/replace": "write",
} as const;

export const SupportSettingsProcedureSchema = z.enum(
  Object.keys(supportSettingsProcedures) as Array<keyof typeof supportSettingsProcedures>,
);

export const supportSettingsRpc = {
  supportSettings: {
    execute: oc
      .input(
        z.object({
          userId: Id,
          spaceId: Id,
          procedure: SupportSettingsProcedureSchema,
          input: z.unknown().optional(),
        }),
      )
      .output(z.unknown()),
  },
};
