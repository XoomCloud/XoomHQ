import { Trans, useLingui } from "@lingui/react/macro";
import type { AccessProfile, Permission, PermissionTier } from "@rakazo/contracts";
import { permissionPolicy } from "@rakazo/contracts";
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
            <UserPicker />
          )}
        </div>
      </main>
    </div>
  );
}

function UserPicker() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<{ value: string; label: string } | null>(null);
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
      {selected ? <UserPermissions key={selected.value} userId={selected.value} /> : null}
    </>
  );
}

function UserPermissions({ userId }: { userId: string }) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const user = useQuery(queries.permissions.user.queryOptions({ input: { userId } }));
  if (user.isPending) return <PageLoading />;
  if (user.isError)
    return <ErrorNotice error={errorDetails(user.error, t`Could not load user permissions`)} />;
  if (user.data.owner) {
    return (
      <p className="text-body text-muted-foreground">
        <Trans>This user is the deployment Owner. Owner access is managed by the server.</Trans>
      </p>
    );
  }
  return <PermissionEditor key={user.data.revision ?? "new"} userId={userId} {...user.data} />;
}

function PermissionEditor({
  userId,
  profile,
  spaces,
  revision,
}: {
  userId: string;
  profile: AccessProfile;
  spaces: readonly { id: string; name: string; organization: string }[];
  revision: string | null;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const [draft, setDraft] = useState(profile);
  const groups = usePermissionGroups();
  const changed = JSON.stringify(draft) !== JSON.stringify(profile);
  const save = useSave({
    save: (input: AccessProfile, rpc) => rpc.permissions.save({ userId, profile: input, revision }),
    stale: [queries.permissions.user.queryOptions({ input: { userId } }).queryKey],
    failed: t`Could not save permissions`,
  });
  const standard = { value: "standard", label: t`Standard` } as const;
  const superUser = { value: "super", label: t`Super User` } as const;
  const tiers = [
    { value: "inherit", label: t`Inherit` },
    { value: "admin", label: t`Admin` },
    superUser,
    standard,
  ] as const;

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
              options={[standard, superUser]}
              onValueChange={(role) => setDraft((current) => ({ ...current, role }))}
              disabled={save.pending}
            />
          }
        />
      </SettingsGroup>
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
          Inherit uses the user’s default role. Permissions marked Managed Spaces apply only in the
          Spaces selected above.
        </Trans>
      </p>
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
                  policy === "space"
                    ? t`Managed Spaces`
                    : policy === "admin"
                      ? t`Requires Admin for this permission`
                      : undefined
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
                      value={draft.tiers[permission] ?? "inherit"}
                      options={tiers}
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
      <div className="sticky bottom-0 flex justify-end border-t bg-background py-3">
        <Button type="submit" disabled={!changed || save.pending}>
          <Trans>Save permissions</Trans>
        </Button>
      </div>
    </form>
  );
}
