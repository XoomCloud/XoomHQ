import type { Permission, Routine } from "@rakazo/contracts";
export function canManageRoutine(
  routine: Routine | null | undefined,
  can: (permission: Permission) => boolean,
) {
  if (!can(routine?.editable === false ? "routineEdit" : "personalRoutines")) return false;
  return (
    !routine ||
    can("routineTriggers") ||
    !(
      routine.useComputer ||
      routine.watch ||
      routine.webhookEnabled ||
      routine.githubEnabled ||
      routine.emailSenders ||
      routine.messageProvider
    )
  );
}
