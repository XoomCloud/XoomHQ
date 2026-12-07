import { useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import type { RpcClient } from "../../../lib/query/rpc";
import { createSpaceRpc } from "../../../lib/query/rpc";

import { useSidebarScroll } from "../sidebar/use-sidebar-scroll";
import { useSpaceEpoch } from "../space-switch";

/** Keep the finished transcript and composer state scoped to the conversation they belong to. */
export function useBotThreadRoute() {
  const { botId } = useParams();
  const [searchParams] = useSearchParams();
  const conversation = botId ? searchParams.get("thread") || undefined : undefined;
  const spaceEpoch = useSpaceEpoch();
  const sidebarScrollRef = useSidebarScroll();
  return {
    conversationThreadId: conversation,
    sidebarScrollRef,
    key: `${spaceEpoch}:${conversation ? `${botId}:${conversation}` : ""}`,
  };
}

export function useThreadRpc(
  rpc: RpcClient,
  spaceId: string | null,
  botId: string | undefined,
  threadId: string | undefined,
) {
  const [threadRpc] = useState(() =>
    botId && threadId ? createSpaceRpc(spaceId, { botId, threadId }) : rpc,
  );
  return threadRpc;
}
