import { scheduledTaskDefaultModel } from "@t3tools/client-runtime/scheduled-task-model";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { repositoryGroupingKeyOf } from "@t3tools/contracts/environment";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { TeamChannel } from "@t3tools/contracts/teamSpace";
import { createModelSelection } from "@t3tools/shared/model";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useEnvironmentSettings } from "../../hooks/useSettings";
import {
  getDefaultProviderInstanceModel,
  providerInstanceEntriesFor,
} from "../../providerInstances";
import { useProjects } from "../../state/entities";
import { useEnvironmentProvidersIgnoringCheckedAt } from "../../state/environments";
import { useManagedPolicy } from "../../state/managedPolicy";
import type { TeamAgentMention } from "./team.logic";

const MENTIONED_DRIVER: Record<TeamAgentMention, string | null> = {
  agent: null,
  claude: "claudeAgent",
  codex: "codex",
};

export function useTeamAgentModel({
  environmentId,
  channel,
  picked,
  preferred,
  mention,
}: {
  readonly environmentId: EnvironmentId;
  readonly channel: TeamChannel;
  readonly picked: ModelSelection | null;
  readonly preferred: ModelSelection | null;
  readonly mention: TeamAgentMention | null;
}) {
  const settings = useEnvironmentSettings(environmentId);
  const providers = useEnvironmentProvidersIgnoringCheckedAt().get(environmentId) ?? [];
  const managedPolicy = useManagedPolicy(environmentId);
  const now = Date.parse(useNowMinute());
  const project =
    useProjects().find(
      ({ environmentId: owner, repositoryIdentity }) =>
        owner === environmentId &&
        channel.repository !== null &&
        repositoryIdentity != null &&
        repositoryGroupingKeyOf(repositoryIdentity) === channel.repository.key,
    ) ?? null;
  const entries = providerInstanceEntriesFor(providers, settings, project?.id ?? null);
  const usual = resolveNewThreadModelSelection({
    defaultSelection: scheduledTaskDefaultModel({ settings, providers, managedPolicy }, project),
    fallbackSelection: settings.fallbackModelSelection,
    providers,
    settings,
    projectId: project?.id ?? null,
    now,
  }).selection;
  const driver = mention === null ? null : MENTIONED_DRIVER[mention];
  const runsDriver = (selection: ModelSelection | null) =>
    selection !== null &&
    (driver === null ||
      entries.find((entry) => entry.instanceId === selection.instanceId)?.driverKind === driver);
  const preferredWorks = entries.some(
    (entry) => entry.instanceId === preferred?.instanceId && entry.enabled && entry.isAvailable,
  );
  const mentioned = entries.find(
    (entry) => entry.driverKind === driver && entry.enabled && entry.isAvailable,
  );
  const mentionedModel =
    mentioned && getDefaultProviderInstanceModel(providers, mentioned.instanceId);
  const selection = runsDriver(picked)
    ? picked
    : preferredWorks
      ? preferred
      : runsDriver(usual)
        ? usual
        : mentioned && mentionedModel
          ? createModelSelection(mentioned.instanceId, mentionedModel)
          : null;
  return {
    entries,
    providers,
    settings,
    selection,
    needsClone: channel.repository !== null && project === null,
  };
}
