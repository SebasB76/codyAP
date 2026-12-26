import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { createModelSelection } from "@t3tools/shared/model";

import { getCustomModelOptionsByInstance } from "../../modelSelection";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import type { useTeamAgentModel } from "./useTeamAgentModel";

export function TeamModelPicker({
  environmentId,
  agent,
  onPick,
}: {
  readonly environmentId: EnvironmentId;
  readonly agent: ReturnType<typeof useTeamAgentModel>;
  readonly onPick: (selection: ModelSelection) => void;
}) {
  const { selection, entries, providers, settings } = agent;
  if (selection === null) return null;
  return (
    <ProviderModelPicker
      environmentId={environmentId}
      activeInstanceId={selection.instanceId}
      model={selection.model}
      lockedProvider={null}
      instanceEntries={entries}
      modelOptionsByInstance={getCustomModelOptionsByInstance(
        settings,
        providers,
        selection.instanceId,
        selection.model,
      )}
      isComposerOwned={false}
      size="xs"
      popupAlign="end"
      onInstanceModelChange={(instanceId, model) => onPick(createModelSelection(instanceId, model))}
    />
  );
}
