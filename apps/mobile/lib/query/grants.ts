import type { Permission } from "@rakazo/contracts";
import { createContext, useContext } from "react";

// Embedded views outside the signed-in shell have their own authorisation flow.
// Inside the shell an unresolved query supplies an empty list. RPCs enforce access independently.
export const Grants = createContext<readonly Permission[] | null>(null);
export function useGrants() {
  const grants = useContext(Grants);
  return (permission: Permission) => grants === null || grants.includes(permission);
}
