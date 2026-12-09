import { MISSING_MODEL_RUN_ERROR } from "@rakazo/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveDeploymentModel } from "../../models/deployment-model.js";
import { mainRole, withModelRoles } from "../../models/model-roles.test-support.js";
import type { ExecutorDeps } from "../executor/executor-deps.js";
import { resolveConnectedModelKey, resolveModelKey, resolveRunModel } from "./run-model.js";

const scope = { userId: "member-example", spaceId: "space-example" };
const saved = {
  deploymentModelProvider: "anthropic",
  deploymentModelId: "claude-sonnet-5",
  deploymentModelCredentialCipher: "sealed-admin-key",
  modelCreditsEnabled: false,
};

function setup(billingEnabled: boolean) {
  const load = vi.fn(async () => JSON.stringify({ kind: "api_key", key: "fake-admin-key" }));
  const deps = {
    billingEnabled,
    prisma: {
      deploymentSettings: { findUnique: vi.fn(async () => saved) },
      organizationModelConnection: { findFirst: vi.fn(async () => null) },
      space: { findFirst: vi.fn(async () => null) },
      userModelPreference: { findFirst: vi.fn(async () => null) },
      userModelCredential: { findFirst: vi.fn(async () => null) },
    },
    secretStore: { load },
  } as unknown as ExecutorDeps;
  return { deps, load };
}

afterEach(() => vi.unstubAllEnvs());

describe("the model an admin set for everyone", () => {
  it("runs on the admin's key and redacts it", async () => {
    const { deps } = setup(false);
    vi.mocked(deps.prisma.deploymentSettings.findUnique).mockResolvedValue(null);
    const registerSecrets = vi.fn();
    const resolved = await resolveModelKey(
      deps,
      scope.userId,
      scope.spaceId,
      null,
      "anthropic",
      "claude-sonnet-5",
      registerSecrets,
      { adminSettings: saved },
    );
    expect(resolved.apiKey).toBe("fake-admin-key");
    expect(resolved.redact).toContain("fake-admin-key");
    expect(registerSecrets).toHaveBeenCalledWith(["fake-admin-key"]);
    expect(resolved.billing).toBe("deployment");
  });

  it("restores the current shared model without a personal connection", async () => {
    const { deps, load } = setup(false);
    const result = await resolveConnectedModelKey(
      deps,
      scope,
      "anthropic",
      "claude-sonnet-5",
      undefined,
      true,
    );
    expect(result.credential).toBeNull();
    expect(result.resolved.apiKey).toBe("fake-admin-key");
    expect(load).toHaveBeenCalledOnce();
  });

  it("serves only the model it was saved for", async () => {
    const { deps, load } = setup(false);
    await expect(
      resolveModelKey(
        deps,
        scope.userId,
        scope.spaceId,
        null,
        "anthropic",
        "claude-opus-5",
        undefined,
        { adminSettings: saved },
      ),
    ).rejects.toThrow(MISSING_MODEL_RUN_ERROR);
    expect(load).not.toHaveBeenCalled();
  });

  it("is never used for the operator's own checker", async () => {
    const { deps, load } = setup(false);
    await expect(
      resolveModelKey(
        deps,
        scope.userId,
        scope.spaceId,
        null,
        "anthropic",
        "claude-sonnet-5",
        undefined,
      ),
    ).rejects.toThrow(MISSING_MODEL_RUN_ERROR);
    expect(load).not.toHaveBeenCalled();
  });

  it("is never used for a call on model credits", async () => {
    const { deps, load } = setup(true);
    await expect(
      resolveModelKey(
        deps,
        scope.userId,
        scope.spaceId,
        null,
        "anthropic",
        "claude-sonnet-5",
        undefined,
        { adminSettings: saved },
      ),
    ).rejects.toThrow(MISSING_MODEL_RUN_ERROR);
    expect(load).not.toHaveBeenCalled();
  });

  it("is never used for a call the operator pays for", async () => {
    const { deps, load } = setup(false);
    await expect(
      resolveModelKey(
        deps,
        scope.userId,
        scope.spaceId,
        null,
        "anthropic",
        "claude-sonnet-5",
        undefined,
        { operatorFunded: true, adminSettings: saved },
      ),
    ).rejects.toThrow(MISSING_MODEL_RUN_ERROR);
    expect(load).not.toHaveBeenCalled();
  });
});

describe("company-funded GPT and Claude", () => {
  it("starts staff runs with the default and serves the alternate model without a personal key", async () => {
    vi.stubEnv("RAKAZO_SHARED_MODELS", "openai:gpt-6-luna,anthropic:claude-sonnet-5");
    vi.stubEnv("OPENAI_API_KEY", "fake-openai-key");
    vi.stubEnv("ANTHROPIC_API_KEY", "fake-anthropic-key");
    vi.stubEnv("OPENROUTER_API_KEY", "fake-unlisted-key");
    const { deps, load } = setup(false);
    vi.mocked(deps.prisma.deploymentSettings.findUnique).mockResolvedValue(null);
    deps.deploymentModelConfigured = resolveDeploymentModel().configured;
    withModelRoles(deps.prisma, [
      mainRole({ userId: "other-member" }, "anthropic", "claude-sonnet-5"),
    ]);
    await expect(resolveRunModel(deps, scope)).resolves.toMatchObject({
      provider: "openai",
      id: "gpt-6-luna",
      apiKey: "fake-openai-key",
      billing: "deployment",
    });
    await expect(
      resolveRunModel(deps, { ...scope, userId: "other-member" }),
    ).resolves.toMatchObject({
      provider: "anthropic",
      id: "claude-sonnet-5",
      apiKey: "fake-anthropic-key",
      billing: "deployment",
    });
    await expect(
      resolveConnectedModelKey(deps, scope, "anthropic", "claude-sonnet-5"),
    ).resolves.toMatchObject({
      credential: null,
      resolved: {
        apiKey: "fake-anthropic-key",
        redact: ["fake-anthropic-key"],
        billing: "deployment",
      },
    });
    await expect(
      resolveModelKey(deps, scope.userId, scope.spaceId, null, "anthropic", "claude-opus-5"),
    ).rejects.toThrow(MISSING_MODEL_RUN_ERROR);
    await expect(
      resolveConnectedModelKey(
        deps,
        scope,
        "openai",
        "gpt-6-luna",
        undefined,
        true,
        "missing-account",
      ),
    ).rejects.toThrow();
    expect(load).not.toHaveBeenCalled();
  });
});
