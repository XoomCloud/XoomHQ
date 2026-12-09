import type { Me, ThreadSnapshot } from "@rakazo/contracts";
import { useQueries } from "@tanstack/react-query";
import { useEffect } from "react";
import type { NavigateFunction } from "react-router-dom";
import type { StoredPreference } from "../../../lib/preferences/stored-preference";
import { createStoredPreference } from "../../../lib/preferences/stored-preference";
import { spaceQueries } from "../../../lib/query/query";
import type { RpcClient } from "../../../lib/query/rpc";
import { rpcForSpace } from "../../../lib/query/rpc";

type SidebarThread = Awaited<ReturnType<RpcClient["threads"]["sidebarBotThreads"]>>[number];

const preferences = new Map<string, StoredPreference<string[]>>();
const empty = createStoredPreference<string[]>({
  key: "rakazo.open-bot-threads",
  parse: () => [],
  serialize: () => null,
});

function openThreadsPreference(userId?: string, spaceId?: string) {
  if (!userId || !spaceId) return empty;
  const key = `rakazo.open-bot-threads:${userId}:${spaceId}`;
  let preference = preferences.get(key);
  if (!preference) {
    preference = createStoredPreference({
      key,
      parse: (raw) => {
        try {
          const ids: unknown = JSON.parse(raw ?? "[]");
          return Array.isArray(ids)
            ? [...new Set(ids.filter((id): id is string => typeof id === "string" && !!id))]
            : [];
        } catch {
          return [];
        }
      },
      serialize: (ids) => (ids.length ? JSON.stringify(ids) : null),
    });
    preferences.set(key, preference);
  }
  return preference;
}

export function useOpenBotThreads(
  me: Pick<Me, "userId" | "spaceId"> | null | undefined,
  activeThreadId: string | undefined,
  snapshot: ThreadSnapshot | null,
  navigate: NavigateFunction,
) {
  const preference = openThreadsPreference(me?.userId, me?.spaceId);
  const ids = preference.use();
  const validatedThreadId =
    activeThreadId && snapshot?.threadId === activeThreadId && snapshot.conversationTitle
      ? activeThreadId
      : undefined;
  useEffect(() => {
    if (!validatedThreadId || preference === empty) return;
    const current = preference.get();
    if (!current.includes(validatedThreadId)) preference.set([...current, validatedThreadId]);
  }, [preference, validatedThreadId]);

  const reads = useQueries({
    queries: me
      ? Array.from({ length: Math.ceil(ids.length / 100) }, (_, index) => {
          const queries = spaceQueries(me.userId, me.spaceId);
          const input = { threadIds: ids.slice(index * 100, (index + 1) * 100) };
          return {
            queryKey: queries.threads.sidebarBotThreads.queryKey({ input }),
            refetchOnWindowFocus: true,
            queryFn: ({ signal }: { signal: AbortSignal }) =>
              rpcForSpace(me.spaceId).threads.sidebarBotThreads(input, { signal }),
          };
        })
      : [],
  });
  const byId = new Map(reads.flatMap(({ data }) => (data ?? []).map((row) => [row.id, row])));
  const byBot = new Map<string, SidebarThread[]>();
  for (const id of ids) {
    const row = byId.get(id);
    if (!row) continue;
    const rows = byBot.get(row.botId);
    if (rows) rows.push(row);
    else byBot.set(row.botId, [row]);
  }

  return {
    byBot,
    ids,
    activeTitle: activeThreadId ? byId.get(activeThreadId)?.title : undefined,
    activeId: activeThreadId,
    close: (botId: string, id: string) => {
      preference.set(preference.get().filter((openId) => openId !== id));
      if (id === activeThreadId) navigate(`/app/${botId}`, { replace: true });
    },
  };
}
