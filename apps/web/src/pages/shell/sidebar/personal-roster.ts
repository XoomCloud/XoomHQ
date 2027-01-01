import { reorderBotTo } from "@rakazo/core";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { spaceQueries } from "../../../lib/query/query";
import { useSidebarView } from "./use-sidebar-view";
import type { SpaceRoster } from "./use-space-roster";

type Layout = { order: string[]; pins: Record<string, boolean> };
function readLayout(key: string | null): Layout {
  if (key) {
    try {
      const value = JSON.parse(window.localStorage.getItem(key) ?? "null");
      if (
        Array.isArray(value?.order) &&
        value.order.every((id: unknown) => typeof id === "string") &&
        typeof value.pins === "object" &&
        value.pins
      )
        return value;
    } catch {
      /* Storage may be disabled. */
    }
  }
  return { order: [], pins: {} };
}
export function arrange<T extends { id: string; pinned: boolean }>(items: T[], layout: Layout) {
  const ranks = new Map(layout.order.map((id, i) => [id, i]));
  const rank = (id: string) => ranks.get(id) ?? ranks.size;
  return items
    .map((item) =>
      typeof layout.pins[item.id] === "boolean" ? { ...item, pinned: layout.pins[item.id]! } : item,
    )
    .sort((a, b) => rank(a.id) - rank(b.id));
}
function usePersonalRoster<
  T extends { id: string; pinned: boolean },
  G extends { id: string; pinned: boolean },
>(
  user: string | null | undefined,
  space: string | undefined,
  bots: T[],
  groups: G[],
  enabled: boolean,
) {
  const key = enabled && user && space ? `xoomhq:sidebar:${JSON.stringify([user, space])}` : null;
  const [state, setState] = useState(() => ({ key, layout: readLayout(key) }));
  if (state.key !== key) setState({ key, layout: readLayout(key) });
  const layout = state.key === key ? state.layout : readLayout(key);
  function save(next: Layout) {
    if (!key) return;
    setState({ key, layout: next });
    try {
      window.localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* Keep the session layout. */
    }
  }
  const arranged = key ? arrange(bots, layout) : bots;
  return {
    bots: arranged,
    groups: key ? arrange(groups, layout) : groups,
    pin: key
      ? (id: string, pinned: boolean) => save({ ...layout, pins: { ...layout.pins, [id]: pinned } })
      : undefined,
    reorder: (source: string, target: string, ids: string[]) => {
      if (ids.includes(source) && ids.includes(target))
        save({ ...layout, order: reorderBotTo(arranged, source, target).map((item) => item.id) });
    },
  };
}

export function useRosterView(
  queries: ReturnType<typeof spaceQueries>,
  roster: SpaceRoster,
  userId: string | undefined,
  isMobileSidebar: boolean,
  query: string,
  snoozeNow: number,
) {
  const { bootstrapMe, bots, groups, spaces, botSections } = roster;
  const rights = useQuery({
    ...queries.permissions.current.queryOptions(),
    enabled: Boolean(userId && bootstrapMe?.spaceId),
  });
  const shared = rights.data?.allowed.includes("botRoster") ?? false;
  const personal = usePersonalRoster(
    userId,
    bootstrapMe?.spaceId,
    bots,
    groups,
    !shared && Boolean(rights.data?.allowed.includes("personalRoster")),
  );
  const reorder = shared ? roster.reorderRosterBot : personal.reorder;
  const sidebar = useSidebarView({
    userId,
    isMobile: isMobileSidebar,
    bootstrapMe,
    spaces,
    bots: personal.bots,
    groups: personal.groups,
    botSections,
    searchQuery: query,
    now: snoozeNow,
  });

  return {
    shared,
    personal,
    reorder,
    sidebar,
    allowed: rights.data?.allowed ?? [],
    canJoin: Boolean(rights.data?.allowed.includes("groups")),
  };
}
