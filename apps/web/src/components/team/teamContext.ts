import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { TeamEntry, TeamSpaceSnapshot } from "@t3tools/contracts/teamSpace";
import { createContext, use } from "react";

export interface TeamContextValue extends TeamSpaceSnapshot {
  readonly environmentId: EnvironmentId;
  readonly canWrite: boolean;
  readonly openEntry: (entry: TeamEntry) => void;
}

export const TeamContext = createContext<TeamContextValue | null>(null);

export function useTeamContext(): TeamContextValue {
  const value = use(TeamContext);
  if (value === null) throw new Error("Team components need a TeamContext.");
  return value;
}
