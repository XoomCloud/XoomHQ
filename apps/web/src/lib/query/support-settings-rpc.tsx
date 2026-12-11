import type { ReactNode } from "react";
import { createContext, useContext, useMemo } from "react";
import type { RpcClient } from "./rpc";
import { createSupportSettingsRpc } from "./rpc";

const SupportSettingsContext = createContext<{
  client: RpcClient;
  spaceId: string;
  supportUserId: string;
} | null>(null);

export function SupportSettingsRpcProvider({
  userId,
  spaceId,
  children,
}: {
  userId: string;
  spaceId: string;
  children: ReactNode;
}) {
  const value = useMemo(
    () => ({ client: createSupportSettingsRpc(userId, spaceId), spaceId, supportUserId: userId }),
    [userId, spaceId],
  );
  return (
    <SupportSettingsContext.Provider value={value}>{children}</SupportSettingsContext.Provider>
  );
}

export function useSupportSettingsRpc() {
  return useContext(SupportSettingsContext);
}
