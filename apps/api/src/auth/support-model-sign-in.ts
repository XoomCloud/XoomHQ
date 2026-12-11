import { createHmac, timingSafeEqual } from "node:crypto";
import { ORPCError } from "@orpc/server";
import { listPiCatalog } from "@rakazo/adapters";
import { ModelOAuthBeginSchema } from "@rakazo/contracts";
import * as z from "zod";

const beginInput = z.object({ provider: z.string().min(1) });
const continueInput = z.looseObject({ loginId: z.string().max(256) });
const signInSteps = new Set([
  "models/completeOAuth",
  "models/submitOAuthCode",
  "models/finishOAuth",
  "models/cancelOAuth",
]);

/** Only the operator session that started a delegated sign-in can continue it. */
export function prepareSupportModelSignIn(
  procedure: string,
  input: unknown,
  target: readonly string[],
  secret: string | undefined,
): { input: unknown; output?: (output: unknown) => unknown } | undefined {
  if (procedure !== "models/beginOAuth" && !signInSteps.has(procedure)) return;
  if (!secret) throw new ORPCError("FORBIDDEN");
  const signatureFor = (loginId: string) =>
    createHmac("sha256", secret)
      .update(JSON.stringify(["support-model-sign-in", ...target, loginId]))
      .digest();

  if (procedure === "models/beginOAuth") {
    const parsed = beginInput.safeParse(input);
    if (!parsed.success) throw new ORPCError("BAD_REQUEST");
    const { provider } = parsed.data;
    if (!listPiCatalog().some((entry) => entry.provider === provider && entry.signIn))
      throw new ORPCError("BAD_REQUEST", {
        message: "Choose a provider with subscription sign-in.",
      });
    return {
      input: { provider, credentialId: null, scope: "account", makeDefault: false, codePage: true },
      output: (output) => {
        const attempt = ModelOAuthBeginSchema.parse(output);
        return {
          ...attempt,
          loginId: `${attempt.loginId}.${signatureFor(attempt.loginId).toString("hex")}`,
        };
      },
    };
  }

  const parsed = continueInput.safeParse(input);
  const [, loginId, signature] = parsed.success
    ? (/^([^.]+)\.([a-f0-9]{64})$/.exec(parsed.data.loginId) ?? [])
    : [];
  if (
    !parsed.success ||
    !loginId ||
    !signature ||
    !timingSafeEqual(signatureFor(loginId), Buffer.from(signature, "hex"))
  )
    throw new ORPCError("NOT_FOUND", { message: "Sign-in not found. Start again." });
  return { input: { ...parsed.data, loginId } };
}
