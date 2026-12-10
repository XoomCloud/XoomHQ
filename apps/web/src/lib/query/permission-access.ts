import type { Permission } from "@rakazo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useSpaceQueries } from "./query";

export function usePermissionAccess(enabled = true): (permission: Permission) => boolean {
  const access = useQuery({
    ...useSpaceQueries().permissions.current.queryOptions(),
    enabled,
  });
  return (permission) => access.data?.allowed.includes(permission) ?? false;
}
