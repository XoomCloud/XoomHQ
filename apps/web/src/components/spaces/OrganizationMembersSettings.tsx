import { Trans, useLingui } from "@lingui/react/macro";
import type {
  OrganizationInvitation,
  OrganizationMember,
  OrganizationMembers,
} from "@rakazo/contracts";
import { accountDisplay } from "@rakazo/core";
import {
  Badge,
  Button,
  CopyTextFallback,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  toast,
} from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { MoreHorizontal } from "lucide-react";
import { useState } from "react";
import { useQueryUserId, useSave } from "../../lib/query/query";
import { errorText } from "../../lib/query/user-error";
import type { Organization } from "../../lib/spaces/organizations";
import { organizationMembersQuery, organizationsQuery } from "../../lib/spaces/organizations";
import { useCopyInviteLink } from "../../lib/spaces/use-copy-invite-link";
import { ConfirmDialog } from "../ConfirmDialog";
import { SettingsPageHeader } from "../settings/SettingsPageHeader";
import { SettingsGroup } from "../settings/SettingsRows";
import { PersonRow } from "./PersonRow";

type Change =
  | { kind: "role"; member: OrganizationMember; role: "admin" | "member" }
  | { kind: "remove"; member: OrganizationMember }
  | { kind: "cancel"; invitation: OrganizationInvitation }
  | { kind: "cancelAccess"; grantId: string };

/** Everyone in the organization; its owner and admins also invite, change roles and remove. */
export function OrganizationMembersSettings({
  organization,
  onBack,
}: {
  organization: Organization;
  onBack: () => void;
}) {
  const { t } = useLingui();
  const userId = useQueryUserId();
  const organizationId = organization.id;
  const query = useQuery(organizationMembersQuery(userId, organizationId));
  // The organization list holds the member count, and its key prefixes this list's.
  const stale = [organizationsQuery(userId).queryKey];
  const [email, setEmail] = useState("");
  const [removing, setRemoving] = useState<OrganizationMember | null>(null);
  const { manualLink, copyLink, dismissManualLink } = useCopyInviteLink();

  const invite = useSave({
    save: async (address: string, rpc) => {
      if (!query.data?.ssoAccess)
        return rpc.organizations.invitations.create({ organizationId, email: address });
      await rpc.organizations.members.addUser({ organizationId, email: address });
      return null;
    },
    stale,
    onSaved: async (sent) => {
      setEmail("");
      if (!sent) return;
      if (sent.emailed) toast(t`Invitation sent`);
      else await copyLink(sent.url);
    },
  });
  const change = useSave({
    save: async (ask: Change, rpc) => {
      if (ask.kind === "cancel") {
        await rpc.organizations.invitations.cancel({
          organizationId,
          invitationId: ask.invitation.id,
        });
      } else if (ask.kind === "cancelAccess") {
        await rpc.organizations.members.cancelSsoAccess({ organizationId, grantId: ask.grantId });
      } else if (ask.kind === "remove") {
        await rpc.organizations.members.remove({ organizationId, userId: ask.member.userId });
      } else {
        await rpc.organizations.members.setRole({
          organizationId,
          userId: ask.member.userId,
          role: ask.role,
        });
      }
    },
    stale,
    onSaved: () => setRemoving(null),
  });

  const members: OrganizationMembers | undefined = query.data;
  const ssoAccess = members?.ssoAccess;
  const canAdd = ssoAccess?.canAdd ?? members?.canManage === true;
  const removingName = removing ? accountDisplay(removing, removing.email).label : "";

  return (
    <div className="space-y-6" data-testid="organization-members">
      <SettingsPageHeader title={t`Members`} onBack={onBack} />
      {canAdd ? (
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const address = email.trim();
            if (address) invite.run(address);
          }}
        >
          <Input
            size="lg"
            type="email"
            required
            aria-label={t`Email`}
            placeholder={t`Email`}
            autoComplete="off"
            value={email}
            disabled={invite.pending}
            onChange={(event) => {
              setEmail(event.target.value);
              invite.reset();
            }}
          />
          <Button type="submit" size="lg" disabled={invite.pending || !email.trim()}>
            {ssoAccess ? <Trans>Add User</Trans> : <Trans>Invite</Trans>}
          </Button>
        </form>
      ) : null}
      {invite.error ? (
        <p role="alert" className="-mt-4 text-body-sm text-destructive">
          {errorText(invite.error, ssoAccess ? t`Could not add user` : t`Could not invite`)}
        </p>
      ) : null}
      <SettingsGroup>
        {members ? (
          <ul className="divide-y divide-border" aria-label={t`Members`}>
            {members.members.map((member) => (
              <PersonRow
                key={member.userId}
                person={member}
                badge={<RoleBadge member={member} />}
                trailing={
                  member.manageable ? (
                    <RowMenu label={accountDisplay(member, member.email).label}>
                      {member.roleChangeable ? (
                        <>
                          <DropdownMenuItem
                            disabled={change.pending}
                            onClick={() =>
                              change.run({
                                kind: "role",
                                member,
                                role: member.role === "admin" ? "member" : "admin",
                              })
                            }
                          >
                            {member.role === "admin" ? (
                              <Trans>Make member</Trans>
                            ) : (
                              <Trans>Make admin</Trans>
                            )}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                        </>
                      ) : null}
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() => {
                          change.reset();
                          setRemoving(member);
                        }}
                      >
                        {ssoAccess ? <Trans>Delete User</Trans> : <Trans>Remove</Trans>}
                      </DropdownMenuItem>
                    </RowMenu>
                  ) : null
                }
              />
            ))}
            {ssoAccess?.pending.map((grant) => (
              <PersonRow
                key={grant.id}
                person={{ name: "", email: grant.email, image: null }}
                badge={
                  <Badge variant="outline">
                    <Trans>Awaiting SSO sign-in</Trans>
                  </Badge>
                }
                trailing={
                  ssoAccess.canDelete ? (
                    <RowMenu label={grant.email}>
                      <DropdownMenuItem
                        variant="destructive"
                        disabled={change.pending}
                        onClick={() => change.run({ kind: "cancelAccess", grantId: grant.id })}
                      >
                        <Trans>Delete User</Trans>
                      </DropdownMenuItem>
                    </RowMenu>
                  ) : null
                }
              />
            ))}
            {members.invitations.map((invitation) => (
              <PersonRow
                key={invitation.id}
                person={{ name: "", email: invitation.email, image: null }}
                badge={
                  <Badge variant="outline">
                    <Trans>Invited</Trans>
                  </Badge>
                }
                trailing={
                  <RowMenu label={invitation.email}>
                    <DropdownMenuItem onClick={() => void copyLink(invitation.url)}>
                      <Trans>Copy invite link</Trans>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      variant="destructive"
                      disabled={change.pending}
                      onClick={() => change.run({ kind: "cancel", invitation })}
                    >
                      <Trans>Cancel invitation</Trans>
                    </DropdownMenuItem>
                  </RowMenu>
                }
              />
            ))}
          </ul>
        ) : (
          <p className="px-4 py-3 text-body-sm text-muted-foreground">
            {query.error ? (
              errorText(query.error, t`Could not load members`)
            ) : (
              <Trans>Loading…</Trans>
            )}
          </p>
        )}
      </SettingsGroup>
      {change.error && !removing ? (
        <p role="alert" className="text-body-sm text-destructive">
          {errorText(change.error)}
        </p>
      ) : null}
      {removing ? (
        <ConfirmDialog
          onCancel={() => setRemoving(null)}
          title={<Trans>Remove {removingName}?</Trans>}
          description={
            ssoAccess ? (
              <Trans>They will lose access to this organization and its Spaces.</Trans>
            ) : (
              <Trans>Spaces only they use pass to you.</Trans>
            )
          }
          error={change.error ? errorText(change.error, t`Could not remove member`) : null}
          busy={change.pending}
          onConfirm={() => change.run({ kind: "remove", member: removing })}
          confirmLabel={ssoAccess ? <Trans>Delete User</Trans> : <Trans>Remove</Trans>}
        />
      ) : null}
      <CopyTextFallback
        open={manualLink !== null}
        onOpenChange={(open) => {
          if (!open) dismissManualLink();
        }}
        text={manualLink ?? ""}
        label={t`Invite link`}
      />
    </div>
  );
}

function RoleBadge({ member }: { member: OrganizationMember }) {
  const role = member.guest ? (
    <Trans>External</Trans>
  ) : member.role === "owner" ? (
    <Trans>Owner</Trans>
  ) : member.role === "admin" ? (
    <Trans>Admin</Trans>
  ) : null;
  if (!role && !member.deactivated) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {role ? <Badge variant="secondary">{role}</Badge> : null}
      {member.deactivated ? (
        <Badge variant="secondary">
          <Trans>Deactivated</Trans>
        </Badge>
      ) : null}
    </div>
  );
}

function RowMenu({ label, children }: { label: string; children: React.ReactNode }) {
  const { t } = useLingui();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t`Actions for ${label}`}
        render={<Button variant="ghost" size="icon-sm" className="text-muted-foreground" />}
      >
        <MoreHorizontal />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-40">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
