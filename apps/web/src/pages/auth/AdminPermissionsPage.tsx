import { Trans, useLingui } from "@lingui/react/macro";
import type { AccessProfile, Permission, PermissionTier } from "@rakazo/contracts";
import { permissionPolicy, permits } from "@rakazo/contracts";
import {
  Button,
  buttonVariants,
  Field,
  FieldGroup,
  FieldLabel,
  Input,
  OptionSelect,
  SectionHeading,
} from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import { useDeferredValue, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { ErrorNotice } from "../../components/ErrorNotice";
import { PageLoading } from "../../components/PageLoading";
import {
  SettingsGroup,
  SettingsRow,
  SettingsSwitchRow,
} from "../../components/settings/SettingsRows";
import { WindowChrome } from "../../components/WindowChrome";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { errorDetails } from "../../lib/query/user-error";
import { usePermissionGroups } from "./permission-groups";
import { SupportUserSettings } from "./SupportUserSettings";

export function AdminPermissionsPage() {
  const { t } = useLingui();
  const access = useQuery(useSpaceQueries().permissions.current.queryOptions());
  if (access.isPending) return <PageLoading />;
  if (access.data && !access.data.owner) return <Navigate to="/app" replace />;

  return (
    <div className="flex h-full min-w-0 flex-col overflow-hidden bg-background">
      <WindowChrome />
      <header className="flex items-center gap-3 border-b px-4 py-3">
        <Link
          to="/admin"
          className={buttonVariants({ variant: "ghost", size: "icon" })}
          aria-label={t`Back`}
        >
          <ChevronLeft className="rtl:rotate-180" />
        </Link>
        <SectionHeading role="heading" aria-level={1}>
          <Trans>User permissions</Trans>
        </SectionHeading>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-6 px-4 py-6">
          {access.isError ? (
            <ErrorNotice error={errorDetails(access.error, t`Could not check permissions`)} />
          ) : (
            <UserPicker
              canGrantOwner={access.data?.canGrantOwner ?? false}
              canManageUserSettings={access.data?.canManageUserSettings === true}
            />
          )}
        </div>
      </main>
    </div>
  );
}

function UserPicker({
  canGrantOwner,
  canManageUserSettings,
}: {
  canGrantOwner: boolean;
  canManageUserSettings: boolean;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<{ value: string; label: string } | null>(null);
  const [editingSettings, setEditingSettings] = useState(false);
  const deferredQuery = useDeferredValue(query);
  const users = useQuery(
    queries.permissions.users.queryOptions({ input: { query: deferredQuery } }),
  );
  const matches = (users.data ?? []).map(({ id, name, email }) => ({
    value: id,
    label: name ? `${name} (${email})` : email,
  }));
  const options =
    selected && !matches.some(({ value }) => value === selected.value)
      ? [selected, ...matches]
      : matches;

  return (
    <>
      <FieldGroup className="grid gap-3 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="permission-search">
            <Trans>Find a user</Trans>
          </FieldLabel>
          <Input
            id="permission-search"
            value={query}
            maxLength={120}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t`Name or email`}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="permission-user">
            <Trans>User</Trans>
          </FieldLabel>
          <OptionSelect
            id="permission-user"
            value={selected?.value ?? null}
            options={options}
            onValueChange={(value) =>
              setSelected(options.find((option) => option.value === value) ?? null)
            }
            placeholder={users.isFetching ? t`Finding users…` : t`Select a user`}
            disabled={!options.length}
          />
        </Field>
      </FieldGroup>
      {users.isError ? (
        <ErrorNotice error={errorDetails(users.error, t`Could not load users`)} />
      ) : null}
      {users.data?.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">
          <Trans>No matching users</Trans>
        </p>
      ) : null}
      {selected && canManageUserSettings ? (
        <Button variant="secondary" onClick={() => setEditingSettings(!editingSettings)}>
          {editingSettings ? <Trans>Edit permissions</Trans> : <Trans>Edit user settings</Trans>}
        </Button>
      ) : null}
      {selected ? (
        editingSettings && canManageUserSettings ? (
          <SupportUserSettings
            key={selected.value}
            userId={selected.value}
            userLabel={selected.label}
          />
        ) : (
          <UserPermissions
            key={selected.value}
            userId={selected.value}
            canGrantOwner={canGrantOwner}
          />
        )
      ) : null}
    </>
  );
}

function UserPermissions({ userId, canGrantOwner }: { userId: string; canGrantOwner: boolean }) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const user = useQuery(queries.permissions.user.queryOptions({ input: { userId } }));
  if (user.isPending) return <PageLoading />;
  if (user.isError)
    return <ErrorNotice error={errorDetails(user.error, t`Could not load user permissions`)} />;
  if (user.data.owner) {
    return (
      <p className="text-body text-muted-foreground">
        <Trans>This Owner account is managed by the server.</Trans>
      </p>
    );
  }
  const mayGrantOwner = user.data.canGrantOwner ?? canGrantOwner;
  if (user.data.profile.role === "owner" && !mayGrantOwner) {
    return (
      <p className="text-body text-muted-foreground">
        <Trans>Only a configured Owner can change this Owner’s role.</Trans>
      </p>
    );
  }
  return (
    <PermissionEditor
      key={user.data.revision ?? "new"}
      userId={userId}
      {...user.data}
      canGrantOwner={mayGrantOwner}
    />
  );
}

function PermissionEditor({
  userId,
  profile,
  spaces,
  revision,
  canGrantOwner,
}: {
  userId: string;
  profile: AccessProfile;
  spaces: readonly { id: string; name: string; organization: string }[];
  revision: string | null;
  canGrantOwner: boolean;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const [draft, setDraft] = useState(profile);
  const groups = usePermissionGroups();
  const [preview, setPreview] = useState(spaces[0]?.id ?? "");
  const changed = JSON.stringify(draft) !== JSON.stringify(profile);
  const save = useSave({
    save: (input: AccessProfile, rpc) => rpc.permissions.save({ userId, profile: input, revision }),
    stale: [queries.permissions.user.queryOptions({ input: { userId } }).queryKey],
    failed: t`Could not save permissions`,
  });
  const standard = { value: "standard", label: t`Standard` } as const;
  const superUser = { value: "super", label: t`Super User` } as const;
  const owner = { value: "owner", label: t`Owner` } as const;
  const roles = canGrantOwner ? [standard, superUser, owner] : [standard, superUser];
  function choices(permission: Permission) {
    const policy = permissionPolicy[permission];
    const label =
      policy === "space"
        ? t`Managed Spaces`
        : policy === "personal"
          ? t`Own resources only`
          : policy === "admin"
            ? t`Admin`
            : t`Enabled`;
    return [
      { value: "inherit", label: t`Inherit` },
      { value: "disabled", label: t`Disabled` },
      { value: policy === "admin" ? "admin" : "super", label },
    ] as const;
  }
  function tierFor(permission: Permission): PermissionTier | "inherit" {
    const value = draft.tiers[permission];
    if (!value) return "inherit";
    const policy = permissionPolicy[permission];
    if (
      value === "disabled" ||
      (value === "standard" && policy !== "standard") ||
      (policy === "admin" && value !== "admin")
    )
      return "disabled";
    return policy === "admin" ? "admin" : "super";
  }

  function setTier(permission: Permission, tier: PermissionTier | "inherit") {
    setDraft((current) => {
      const overrides = { ...current.tiers };
      if (tier === "inherit") delete overrides[permission];
      else overrides[permission] = tier;
      return { ...current, tiers: overrides };
    });
  }

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (changed) save.run(draft);
      }}
    >
      <SettingsGroup title={<Trans>Default access</Trans>}>
        <SettingsRow
          label={<Trans>Role</Trans>}
          labelFor="permission-role"
          control={
            <OptionSelect
              id="permission-role"
              value={draft.role}
              options={roles}
              onValueChange={(role) => setDraft((current) => ({ ...current, role }))}
              disabled={save.pending}
            />
          }
        />
      </SettingsGroup>
      {draft.role === "owner" ? (
        <p className="text-body-sm text-muted-foreground">
          <Trans>
            Owners can manage the deployment and assign Standard or Super User access. They can open
            Spaces they belong to.
          </Trans>
        </p>
      ) : (
        <>
          <SettingsGroup title={<Trans>Managed Spaces</Trans>}>
            {spaces.length ? (
              spaces.map(({ id, name, organization }) => (
                <SettingsSwitchRow
                  key={id}
                  label={name}
                  description={organization}
                  disabled={save.pending}
                  checked={draft.managedSpaceIds.includes(id)}
                  onCheckedChange={(checked) =>
                    setDraft((current) => ({
                      ...current,
                      managedSpaceIds: checked
                        ? [...current.managedSpaceIds, id]
                        : current.managedSpaceIds.filter((selected) => selected !== id),
                    }))
                  }
                />
              ))
            ) : (
              <SettingsRow label={<Trans>This user has no Space memberships.</Trans>} />
            )}
          </SettingsGroup>
          <p className="text-body-sm text-muted-foreground">
            <Trans>
              Inherit uses the user’s default role. Permissions marked Managed Spaces apply only in
              the Spaces selected above.
            </Trans>
          </p>
          {spaces.length > 0 && (
            <SettingsGroup title={t`Preview role permissions`}>
              <SettingsRow
                label={t`Space`}
                labelFor="preview-space"
                description={t`Includes unsaved edits. Ownership and provider checks still apply.`}
                control={
                  <OptionSelect
                    id="preview-space"
                    value={preview}
                    options={spaces.map((s) => ({
                      value: s.id,
                      label: `${s.organization} / ${s.name}`,
                    }))}
                    onValueChange={setPreview}
                  />
                }
              />
            </SettingsGroup>
          )}
          {groups.map(({ title, permissions }) => (
            <SettingsGroup key={title} title={title}>
              {permissions.map(([permission, label]) => {
                const policy = permissionPolicy[permission];
                const id = `permission-${permission}`;
                return (
                  <SettingsRow
                    key={permission}
                    label={label}
                    labelFor={policy === "owner" ? undefined : id}
                    description={
                      policy === "owner"
                        ? undefined
                        : !permits(draft, preview, permission)
                          ? t`Blocked`
                          : policy === "personal"
                            ? t`Own resources only`
                            : policy === "space"
                              ? t`Allowed in this Space`
                              : t`Allowed`
                    }
                    control={
                      policy === "owner" ? (
                        <span className="text-body-sm text-muted-foreground">
                          <Trans>Owner only</Trans>
                        </span>
                      ) : (
                        <OptionSelect
                          id={id}
                          className="min-w-32"
                          value={tierFor(permission)}
                          options={choices(permission)}
                          disabled={save.pending}
                          onValueChange={(tier) => setTier(permission, tier)}
                        />
                      )
                    }
                  />
                );
              })}
            </SettingsGroup>
          ))}
        </>
      )}
      <div className="sticky bottom-0 flex justify-end border-t bg-background py-3">
        <Button type="submit" disabled={!changed || save.pending}>
          <Trans>Save permissions</Trans>
        </Button>
      </div>
    </form>
  );
}
