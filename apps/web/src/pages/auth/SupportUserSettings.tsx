import { Trans, useLingui } from "@lingui/react/macro";
import type { ModelRole, SettingsScope, SpaceSetting } from "@rakazo/contracts";
import { Button, Field, FieldGroup, FieldLabel, OptionSelect } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ErrorNotice } from "../../components/ErrorNotice";
import { PageLoading } from "../../components/PageLoading";
import { ApprovalRulesSettings } from "../../components/settings/ApprovalRulesSettings";
import { SettingsGroup, SettingsRow } from "../../components/settings/SettingsRows";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { SupportSettingsRpcProvider } from "../../lib/query/support-settings-rpc";
import { errorDetails } from "../../lib/query/user-error";
import { ModelRoleSettings } from "../model-settings/ModelRoleSettings";
import { MemoryProviderSettings } from "../settings/MemorySettingsOverlay";
import { SupportAppSettings } from "./support-app-settings";
import { SupportModelConnection } from "./support-model-connection";
import { SupportVoiceSettings } from "./support-voice-settings";

const areas = ["models", "approvals", "memory", "voice", "apps"] as const;
type Area = (typeof areas)[number];

export function SupportUserSettings({ userId, userLabel }: { userId: string; userLabel: string }) {
  const queries = useSpaceQueries();
  const user = useQuery(queries.permissions.user.queryOptions({ input: { userId } }));
  const { t } = useLingui();
  const [selectedSpace, setSelectedSpace] = useState<string>();
  const space = user.data?.spaces.find(({ id }) => id === selectedSpace) ?? user.data?.spaces[0];
  const [scope, setScope] = useState<SettingsScope>("account");
  const [area, selectArea] = useState<Area>("models");
  const options: Record<Area, string> = {
    models: t`Models`,
    approvals: t`Approvals`,
    memory: t`Memory`,
    voice: t`Voice`,
    apps: t`Apps`,
  };

  if (user.isError)
    return <ErrorNotice error={errorDetails(user.error, t`Could not load the user`)} />;
  if (user.isPending) return <PageLoading />;
  if (!space)
    return (
      <p className="text-body-sm text-muted-foreground">
        <Trans>This user has no Space memberships.</Trans>
      </p>
    );

  return (
    <div className="space-y-5" data-testid="support-user-settings">
      <FieldGroup className="grid gap-3 sm:grid-cols-3">
        <Field>
          <FieldLabel htmlFor="support-area">
            <Trans>Settings</Trans>
          </FieldLabel>
          <OptionSelect
            id="support-area"
            value={area}
            options={areas.map((value) => ({ value, label: options[value] }))}
            onValueChange={selectArea}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="support-space">
            <Trans>Space</Trans>
          </FieldLabel>
          <OptionSelect
            id="support-space"
            value={space.id}
            options={user.data.spaces.map(({ id, name, organization }) => ({
              value: id,
              label: name === organization ? name : `${organization} / ${name}`,
            }))}
            onValueChange={setSelectedSpace}
          />
        </Field>
        {area !== "apps" ? (
          <Field>
            <FieldLabel htmlFor="support-scope">
              <Trans>Applies to</Trans>
            </FieldLabel>
            <OptionSelect
              id="support-scope"
              value={scope}
              options={[
                { value: "account", label: t`Account defaults` },
                { value: "space", label: t`Selected Space` },
              ]}
              onValueChange={setScope}
            />
          </Field>
        ) : null}
      </FieldGroup>
      <SupportSettingsRpcProvider userId={userId} spaceId={space.id}>
        {area === "models" && scope === "account" ? (
          <SupportModelConnection key={space.id} userLabel={userLabel} />
        ) : null}
        <SupportSettingsArea
          key={`${space.id}:${scope}:${area}`}
          userId={userId}
          spaceId={space.id}
          scope={scope}
          area={area}
        />
      </SupportSettingsRpcProvider>
    </div>
  );
}

const overrideFor: Partial<Record<Area, SpaceSetting>> = {
  models: "models",
  approvals: "confirmations",
  voice: "voice",
};

function SupportSettingsArea({
  userId,
  spaceId,
  scope,
  area,
}: {
  userId: string;
  spaceId: string;
  scope: SettingsScope;
  area: Area;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const setting = scope === "space" ? overrideFor[area] : undefined;
  const options = queries.spaceSettings.overrides.queryOptions();
  const overrides = useQuery({ ...options, enabled: Boolean(setting) });
  const save = useSave({
    save: (key: SpaceSetting, rpc) =>
      rpc.spaceSettings.setOverride({ setting: key, enabled: true }),
    stale: [options.queryKey],
    failed: t`Could not customize Space settings`,
  });

  if (setting) {
    if (overrides.isError)
      return (
        <ErrorNotice error={errorDetails(overrides.error, t`Could not load Space settings`)} />
      );
    if (overrides.isPending) return <PageLoading />;
    if (!overrides.data.includes(setting))
      return (
        <SettingsGroup>
          <SettingsRow
            label={t`Following account defaults`}
            control={
              <Button variant="secondary" disabled={save.pending} onClick={() => save.run(setting)}>
                <Trans>Customize for this Space</Trans>
              </Button>
            }
          />
        </SettingsGroup>
      );
  }
  if (area === "models") return <SupportModels userId={userId} spaceId={spaceId} scope={scope} />;
  if (area === "approvals")
    return <ApprovalRulesSettings scope={scope} showSpendingLimit={false} />;
  if (area === "memory") return <MemoryProviderSettings scope={scope} />;
  if (area === "voice") return <SupportVoiceSettings scope={scope} />;
  return <SupportAppSettings />;
}

function SupportModels({
  userId,
  spaceId,
  scope,
}: {
  userId: string;
  spaceId: string;
  scope: SettingsScope;
}) {
  const { t } = useLingui();
  const credentials = useQuery(useSpaceQueries().models.credentials.queryOptions());
  if (credentials.isError)
    return (
      <ErrorNotice
        error={errorDetails(credentials.error, t`Could not load the user's model connections`)}
      />
    );
  if (credentials.isPending) return <PageLoading />;
  const roles = [
    { id: "main", label: t`Chat` },
    { id: "approval", label: t`Auto Review` },
    { id: "computer", label: t`Computer use` },
  ] satisfies { id: ModelRole; label: string }[];
  return (
    <div className="space-y-5">
      {roles.map(({ id, label }) => (
        <ModelRoleSettings
          key={id}
          userId={userId}
          spaceId={spaceId}
          scope={scope}
          modelRole={id}
          title={label}
          defaultLabel={t`Use default`}
          credentials={credentials.data}
          providers={[]}
          providerLabel={(provider) =>
            credentials.data.find((entry) => entry.provider === provider)?.label || provider
          }
          thinking
        />
      ))}
    </div>
  );
}
