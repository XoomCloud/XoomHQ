import type { Bot } from "@rakazo/contracts";
import { bestEffort } from "@rakazo/logging/best-effort";
import type { RefObject } from "react";
import type { createSpaceRpc, RpcClient } from "../../lib/query/rpc";
import { selectedSpaceId, selectSpace } from "../../lib/query/rpc";
import { commitSpaceRename } from "./sidebar/space-sidebar";
import type { useSpaceRoster } from "./sidebar/use-space-roster";

type Roster = ReturnType<typeof useSpaceRoster>;

/** Space membership changes and opening bots added to the space. */
export function useSpaceActions({
  rpc,
  alive,
  setSpaces,
  refreshBots,
  bootstrapMe,
  closePanel,
  addCreatedBot,
  openBot,
}: {
  rpc: ReturnType<typeof createSpaceRpc>;
  alive: RefObject<boolean>;
  setSpaces: Roster["setSpaces"];
  refreshBots: Roster["refreshBots"];
  bootstrapMe: Roster["bootstrapMe"];
  closePanel: () => void;
  addCreatedBot: Roster["addCreatedBot"];
  openBot: (id: string) => void;
}) {
  async function renameSpace(spaceId: string, name: string, client: RpcClient) {
    await commitSpaceRename({
      rename: async () => {
        await client.spaces.rename({ spaceId, name });
      },
      apply: () => {
        setSpaces((current) =>
          current.map((space) => (space.id === spaceId ? { ...space, name } : space)),
        );
      },
      refresh: () => refreshBots(),
    });
  }

  async function removeSpace(spaceId: string) {
    const result = await rpc.spaces.remove({ spaceId });
    if (!alive.current) return;
    closePanel();
    const effectiveSpaceId = selectedSpaceId() ?? bootstrapMe?.spaceId;
    if (effectiveSpaceId === spaceId) {
      // The auth boundary changed, so reload like a space switch.
      if (selectSpace(result.activeSpaceId)) {
        window.location.assign("/app");
        return;
      }
    }
    await refreshBots(true);
  }

  async function leftSpace(spaceId: string, activeSpaceId: string) {
    const effectiveSpaceId = selectedSpaceId() ?? bootstrapMe?.spaceId;
    // Leaving the open space changes the auth boundary, so reload like a space switch.
    if (effectiveSpaceId === spaceId && selectSpace(activeSpaceId)) {
      window.location.assign("/app");
      return;
    }
    await refreshBots(true);
  }

  function openCreatedBot(bot: Bot) {
    addCreatedBot(bot);
    openBot(bot.id);
    closePanel();
  }

  function openBotFromOverlay(bot: Bot) {
    openCreatedBot(bot);
    void bestEffort("refresh bots after opening one", refreshBots());
  }

  return { renameSpace, removeSpace, leftSpace, openCreatedBot, openBotFromOverlay };
}
