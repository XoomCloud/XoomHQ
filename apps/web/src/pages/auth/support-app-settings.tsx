import { Trans, useLingui } from "@lingui/react/macro";
import type { BotMcpServer } from "@rakazo/contracts";
import { OptionSelect } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ErrorNotice } from "../../components/ErrorNotice";
import { PageLoading } from "../../components/PageLoading";
import {
  SettingsGroup,
  SettingsRow,
  SettingsSwitchRow,
} from "../../components/settings/SettingsRows";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { errorDetails } from "../../lib/query/user-error";

export function SupportAppSettings() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const [selected, setSelected] = useState<string>();
  const bots = useQuery(queries.bots.list.queryOptions());
  const servers = useQuery(queries.mcp.servers.list.queryOptions());
  const options = (bots.data ?? [])
    .filter(({ archivedAt }) => !archivedAt)
    .map(({ id, name }) => ({ value: id, label: name }));
  const botId = options.find(({ value }) => value === selected)?.value ?? options[0]?.value;
  const assignmentsQuery = queries.mcp.assignments.list.queryOptions({
    input: { botId: botId ?? "" },
  });
  const assignments = useQuery({ ...assignmentsQuery, enabled: Boolean(botId) });
  const save = useSave({
    save: (
      change: {
        botId: string;
        assignments: Pick<BotMcpServer, "serverId" | "allowAllTools" | "allowedTools">[];
      },
      rpc,
    ) => rpc.mcp.assignments.replace(change),
    stale: [assignmentsQuery.queryKey],
    failed: t`Could not save app access`,
  });
  const loadError = bots.error ?? servers.error ?? assignments.error;
  if (loadError)
    return <ErrorNotice error={errorDetails(loadError, t`Could not load app access`)} />;
  if (bots.isPending || servers.isPending) return <PageLoading />;
  if (!botId || !servers.data?.length)
    return (
      <p className="text-body-sm text-muted-foreground">
        <Trans>This Space needs a bot and a connected app to manage access.</Trans>
      </p>
    );

  return (
    <SettingsGroup>
      <SettingsRow
        label={t`Bot`}
        labelFor="support-app-bot"
        control={
          <OptionSelect
            id="support-app-bot"
            value={botId}
            options={options}
            disabled={save.pending}
            onValueChange={setSelected}
          />
        }
      />
      {servers.data.map((server) => {
        const assigned = assignments.data?.some(({ serverId }) => serverId === server.id) ?? false;
        return (
          <SettingsSwitchRow
            key={server.id}
            label={server.name}
            description={server.allBots ? t`Available to all bots` : undefined}
            checked={Boolean(server.allBots || assigned)}
            disabled={
              save.pending || assignments.isFetching || !assignments.data || Boolean(server.allBots)
            }
            onCheckedChange={(checked) => {
              const next = (assignments.data ?? [])
                .filter(({ serverId }) => serverId !== server.id)
                .map(({ serverId, allowAllTools, allowedTools }) => ({
                  serverId,
                  allowAllTools,
                  allowedTools,
                }));
              if (checked)
                next.push({ serverId: server.id, allowAllTools: true, allowedTools: [] });
              save.run({ botId, assignments: next });
            }}
          />
        );
      })}
    </SettingsGroup>
  );
}
