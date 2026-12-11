import { Trans, useLingui } from "@lingui/react/macro";
import type { SettingsScope } from "@rakazo/contracts";
import { OptionSelect } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ErrorNotice } from "../../components/ErrorNotice";
import { PageLoading } from "../../components/PageLoading";
import { SettingsGroup, SettingsRow } from "../../components/settings/SettingsRows";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { errorDetails } from "../../lib/query/user-error";

export function SupportVoiceSettings({ scope }: { scope: SettingsScope }) {
  const { t } = useLingui();
  const voice = useSpaceQueries().voice;
  const [selected, setSelected] = useState<string>();
  const credentials = useQuery(voice.credentials.queryOptions({ input: { scope } }));
  const catalog = useQuery(voice.catalog.queryOptions());
  const connections = credentials.data ?? [];
  const connection =
    connections.find(({ provider }) => provider === selected) ??
    connections.find(({ isDefault }) => isDefault) ??
    connections[0];
  const provider = connection?.provider;
  const voices = useQuery({
    ...voice.voices.queryOptions({ input: { scope, provider } }),
    enabled: Boolean(provider),
  });
  const models = useQuery({
    ...voice.models.queryOptions({ input: { scope, provider: provider ?? "" } }),
    enabled: Boolean(catalog.data?.find(({ id }) => id === provider)?.speechModels),
  });
  const save = useSave({
    save: async (value: { voiceId: string } | { speechModel: string }, rpc) => {
      if (!provider) return;
      if ("voiceId" in value) await rpc.voice.setVoice({ scope, provider, ...value });
      else await rpc.voice.setSpeechModel({ scope, provider, ...value });
    },
    stale: [voice.credentials.key(), voice.status.key()],
    failed: t`Could not save voice settings`,
  });
  const loadError = credentials.error ?? catalog.error;
  if (loadError)
    return <ErrorNotice error={errorDetails(loadError, t`Could not load voice settings`)} />;
  if (credentials.isPending || catalog.isPending) return <PageLoading />;
  if (!connection)
    return (
      <p className="text-body-sm text-muted-foreground">
        <Trans>This user has no voice connections.</Trans>
      </p>
    );

  return (
    <SettingsGroup>
      <SettingsRow
        label={t`Voice connection`}
        labelFor="support-voice-provider"
        control={
          <OptionSelect
            id="support-voice-provider"
            value={connection.provider}
            disabled={save.pending}
            options={connections.map(({ provider }) => ({
              value: provider,
              label: catalog.data?.find(({ id }) => id === provider)?.name ?? provider,
            }))}
            onValueChange={setSelected}
          />
        }
      />
      {(voices.error ?? models.error) ? (
        <SettingsRow
          label={
            <ErrorNotice
              error={errorDetails(voices.error ?? models.error, t`Could not load voice options`)}
            />
          }
        />
      ) : null}
      <SettingsRow
        label={t`Voice`}
        labelFor="support-voice-choice"
        control={
          <OptionSelect
            id="support-voice-choice"
            value={connection.voiceId || null}
            options={(voices.data ?? []).map(({ id, label }) => ({ value: id, label }))}
            placeholder={t`Select a voice`}
            disabled={save.pending || !voices.data?.length}
            onValueChange={(voiceId) => save.run({ voiceId })}
          />
        }
      />
      {models.data?.length ? (
        <SettingsRow
          label={t`Speech model`}
          labelFor="support-speech-model"
          control={
            <OptionSelect
              id="support-speech-model"
              value={connection.speechModel || "default"}
              options={[
                { value: "default", label: t`Use default` },
                ...models.data.map(({ id, label }) => ({ value: id, label })),
              ]}
              disabled={save.pending}
              onValueChange={(value) => save.run({ speechModel: value === "default" ? "" : value })}
            />
          }
        />
      ) : null}
    </SettingsGroup>
  );
}
