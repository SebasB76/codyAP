import { useAtomValue } from "@effect/atom-react";
import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import * as Atom from "effect/reactivity/Atom";

import { environmentCatalog } from "../../connection/catalog";
import { environmentPresentations, environmentSummaries } from "../../state/presentation";
import { primaryEnvironmentIdAtom } from "../../state/primaryEnvironment";
import { expectsPrimaryEnvironment } from "../../state/shell";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { readEnvironmentScope } from "../../state/session";
import { environmentStartingAtom } from "../workflows/useWorkflowEnvironmentIds";

const teamEnvironmentIdsAtom = Atom.make((get): ReadonlyArray<EnvironmentId> => {
  const primary = get(primaryEnvironmentIdAtom);
  return get(environmentSummaries.environmentIdsAtom)
    .filter(
      (id) =>
        get(environmentPresentations.presentationAtom(id))?.serverConfig?.environment.capabilities
          .teamSpace === true,
    )
    .toSorted((a, b) => Number(b === primary) - Number(a === primary));
});

const teamEnvironmentIdAtom = Atom.make((get) => get(teamEnvironmentIdsAtom)[0] ?? null);

const teamStartingAtom = Atom.make((get) => {
  if (get(teamEnvironmentIdsAtom).length > 0) return false;
  const catalog = get(environmentCatalog.catalogValueAtom);
  if (!catalog.isReady) return true;
  if (expectsPrimaryEnvironment() && get(primaryEnvironmentIdAtom) === null) return true;
  return Array.from(enabledEnvironmentIds(catalog)).some((id) => get(environmentStartingAtom(id)));
});

export function useTeamEnvironmentIds() {
  return useAtomValue(teamEnvironmentIdsAtom);
}

export function useTeamEnvironmentId() {
  return useAtomValue(teamEnvironmentIdAtom);
}

export function useTeamStarting() {
  return useAtomValue(teamStartingAtom);
}

export const readCanBringTeammate = (environmentId: EnvironmentId) =>
  appAtomRegistry.get(teamEnvironmentIdsAtom).includes(environmentId) &&
  readEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
