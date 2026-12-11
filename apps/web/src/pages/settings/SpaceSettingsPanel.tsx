import { Trans, useLingui } from "@lingui/react/macro";
import { Button, Input, OptionSelect } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { SettingsGroup, SettingsRow } from "../../components/settings/SettingsRows";
import { SpaceMembersSettings } from "../../components/spaces/SpaceMembersSettings";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import type { RpcClient } from "../../lib/query/rpc";
import { errorText } from "../../lib/query/user-error";
import type { SettingsSpace } from "../shell/create-delete-dialogs";
import { DeleteSpaceDialog } from "../shell/create-delete-dialogs";
import { SpaceSettingOverrides } from "./SpaceSettingOverrides";

/**
 * One space's page: its name, its members, the account settings it customizes, and deletion for
 * its owner.
 */
export function SpaceSettingsPanel({
  space,
  lone = false,
  onRename,
  onDelete,
  onLeft,
  onClose,
  onBusyChange,
  onUpgrade,
}: {
  space: SettingsSpace;
  /** The only Space follows the account, so its overrides show only once one was customized. */
  lone?: boolean;
  onRename: (name: string, client: RpcClient) => Promise<void>;
  onDelete: () => Promise<void>;
  /** After leaving, with the space the server moved this person to. */
  onLeft: (activeSpaceId: string) => void;
  onClose: () => void;
  onBusyChange?: (busy: boolean) => void;
  /** Opens billing, offered when a size above the plan is picked. */
  onUpgrade?: () => void;
}) {
  const { t } = useLingui();
  const nameId = useId();
  const [draft, setDraft] = useState(space.name);
  const rename = useSave({
    save: (name: string, client) => onRename(name, client),
    onSaved: (_, name) => setDraft(name),
    failed: t`Could not rename space`,
  });
  const pending = rename.pending;
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [overridesBusy, setOverridesBusy] = useState(false);
  // A rename in flight holds the dialog open, so a failure is shown instead of lost on leaving.
  const [modelBusy, setModelBusy] = useState(false);
  const busy = pending || overridesBusy || modelBusy;
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  function save() {
    const trimmed = draft.trim();
    if (pending) return;
    if (!trimmed || trimmed === space.name) {
      setDraft(space.name);
      rename.reset();
      return;
    }
    rename.run(trimmed);
  }

  return (
    <div className="space-y-8" data-testid="space-settings">
      {space.canRename ? (
        <SettingsGroup>
          <SettingsRow
            label={<Trans>Name</Trans>}
            labelFor={nameId}
            control={
              <Input
                id={nameId}
                className="w-56"
                maxLength={60}
                value={draft}
                disabled={pending}
                onChange={(event) => {
                  setDraft(event.target.value);
                  rename.reset();
                }}
                onBlur={save}
                onKeyDown={(event) => {
                  if (event.key === "Escape") event.stopPropagation();
                  // Enter or Escape that ends an IME composition is not a commit or cancel.
                  if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                  if (event.key === "Enter") {
                    event.currentTarget.blur();
                  }
                  if (event.key === "Escape") {
                    setDraft(space.name);
                    rename.reset();
                  }
                }}
              />
            }
          />
        </SettingsGroup>
      ) : null}
      <SpaceMembersSettings space={space} onLeft={onLeft} />
      {space.canManageModel ? <SpaceDefaultModel onBusyChange={setModelBusy} /> : null}
      <SpaceSettingOverrides
        hideUntilCustomized={lone}
        onUpgrade={onUpgrade}
        ownsSpace={space.canRename}
        onClose={onClose}
        onBusyChange={setOverridesBusy}
      />
      {space.canDelete ? (
        // A setting still saving would race the deletion.
        <Button
          variant="destructive-secondary"
          disabled={busy}
          onClick={() => setConfirmingDelete(true)}
        >
          <Trash2 data-icon="inline-start" />
          <Trans>Delete space</Trans>
        </Button>
      ) : null}
      {confirmingDelete ? (
        <DeleteSpaceDialog
          space={space}
          onCancel={() => setConfirmingDelete(false)}
          onConfirm={onDelete}
        />
      ) : null}
    </div>
  );
}

function SpaceDefaultModel({ onBusyChange }: { onBusyChange: (busy: boolean) => void }) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const modelQuery = queries.spaceSettings.defaultModel.queryOptions();
  const model = useQuery(modelQuery);
  const saveModel = useSave({
    save: (id: string | null, client) => client.spaceSettings.setDefaultModel({ id }),
    stale: [
      modelQuery.queryKey,
      queries.models.organizationConnections.available.queryOptions().queryKey,
    ],
    failed: t`Could not change the Space model`,
  });
  const modelId = useId();
  useEffect(() => {
    onBusyChange(saveModel.pending);
    return () => onBusyChange(false);
  }, [onBusyChange, saveModel.pending]);

  return (
    <SettingsGroup>
      <SettingsRow
        label={<Trans>Space default model</Trans>}
        labelFor={modelId}
        description={
          model.error ? (
            errorText(model.error, t`Could not load Space models`)
          ) : (
            <Trans>Applies when a bot or member follows the shared default.</Trans>
          )
        }
        control={
          <OptionSelect
            id={modelId}
            value={model.data?.id ?? "organization-default"}
            onValueChange={(id) => saveModel.run(id === "organization-default" ? null : id)}
            options={[
              { value: "organization-default", label: t`Use organization default` },
              ...(model.data?.connections.map(({ id, label, modelId }) => ({
                value: id,
                label: label === modelId ? label : `${label} (${modelId})`,
              })) ?? []),
            ]}
            disabled={!model.data || saveModel.pending}
          />
        }
      />
    </SettingsGroup>
  );
}
