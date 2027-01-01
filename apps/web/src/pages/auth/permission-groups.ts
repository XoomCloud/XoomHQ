import { useLingui } from "@lingui/react/macro";
import type { Permission } from "@rakazo/contracts";

export function usePermissionGroups(): {
  title: string;
  permissions: [Permission, string][];
}[] {
  const { t } = useLingui();
  return [
    {
      title: t`Workspace and members`,
      permissions: [
        ["organization", t`Create, rename or delete organizations`],
        ["roles", t`Manage organization roles and invitations`],
        ["spaceCreate", t`Create Spaces`],
        ["spaceMembers", t`Manage Space members`],
        ["spaceDelete", t`Delete Spaces`],
        ["spaceSettings", t`Rename Spaces and edit Space settings`],
      ],
    },
    {
      title: t`Bots and chats`,
      permissions: [
        ["botCreate", t`Create, import and duplicate bots`],
        ["botIdentity", t`Rename bots and change their appearance`],
        ["botProfile", t`Edit bot profiles and instructions`],
        ["personalRoster", t`Arrange my sidebar on this device`],
        ["botRoster", t`Organize bots and sections`],
        ["botArchive", t`Archive and restore bots and groups`],
        ["clearShared", t`Clear conversations`],
        ["botDelete", t`Delete bots and groups`],
        ["groups", t`Create and edit group chats`],
        ["botExport", t`Export bots and memory notes`],
      ],
    },
    {
      title: t`Models, memory and voice`,
      permissions: [
        ["personalModels", t`Choose personal models and thinking levels`],
        ["personalMemory", t`Manage personal memory`],
        ["botModels", t`Choose shared bot models`],
        ["modelConnections", t`Manage model connections`],
        ["modelPolicy", t`Manage shared models and deployment defaults`],
        ["memory", t`Edit memory notes and defaults`],
        ["memoryProvider", t`Manage memory providers`],
        ["voice", t`Set bot voices`],
        ["voiceProvider", t`Manage personal voice providers and voices`],
      ],
    },
    {
      title: t`Apps, skills and secrets`,
      permissions: [
        ["approvedApps", t`Connect and manage approved apps`],
        ["personalMcp", t`Manage personal MCP servers and sign-ins`],
        ["customApps", t`Manage organization MCP servers, plugins and page apps`],
        ["appGrants", t`Manage bot access to apps`],
        ["personalSkills", t`Manage personal skills`],
        ["skills", t`Create, edit and remove skills`],
        ["publishPlugins", t`Review marketplace submissions`],
        ["personalVault", t`Manage personal vault entries`],
        ["vault", t`Import credentials and manage bot secrets`],
        ["revealSecrets", t`Reveal secrets and manage the organization vault`],
        ["messaging", t`Manage messaging connections`],
        ["externalAccess", t`Manage external access, invitations and bot webhooks`],
      ],
    },
    {
      title: t`Computers, approvals and routines`,
      permissions: [
        ["computers", t`Configure and manage bot computers`],
        ["deviceAccess", t`Access computer terminals and grant device access`],
        ["computerProvider", t`Manage computer providers`],
        ["approvalRules", t`Manage approval rules`],
        ["approvalBypass", t`Allow actions to run without approval`],
        ["personalRoutines", t`Manage personal scheduled routines`],
        ["routineEdit", t`Create, change and test routines`],
        ["routineTriggers", t`Manage external routine triggers`],
      ],
    },
    {
      title: t`Data, billing and deployment`,
      permissions: [
        ["keys", t`Create API keys`],
        ["accountData", t`Export account data`],
        ["publicSharing", t`Publish or share pages externally`],
        ["spending", t`Manage billing and spending`],
        ["usage", t`View detailed usage`],
        ["adminSettings", t`Manage the deployment and updates`],
      ],
    },
  ];
}
