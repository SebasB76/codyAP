import {
  CommandId,
  GitRefName,
  MessageId,
  ProjectId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import {
  type TeamChannel,
  type TeamEntry,
  type TeamRepository,
  type TeamSpaceAskAgentInput,
  TeamSpaceError,
} from "@t3tools/contracts/teamSpace";
import { repositoryGroupingKeyOf } from "@t3tools/contracts/environment";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import { firstLineTitle } from "../mcp/firstLineTitle.ts";
import * as ThreadLaunch from "../orchestration-v2/ThreadLaunchService.ts";
import * as ManagedProjectFolders from "../project/ManagedProjectFolders.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as Repositories from "../sourceControl/SourceControlRepositoryService.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as TeamSpace from "./TeamSpace.ts";

const isTeamSpaceError = Schema.is(TeamSpaceError);

const launchFailed = (message: string) => (cause: unknown) =>
  new TeamSpaceError({ reason: "launch_failed", message, cause });

const cloneFor = Effect.fn("askTeamAgent.cloneFor")(function* (repository: TeamRepository) {
  const path = yield* Path.Path;
  const random = yield* SecureRandom.SecureRandom;
  const repositories = yield* Repositories.SourceControlRepositoryService;
  const projects = yield* ProjectService.ProjectService;
  const settings = yield* (yield* ServerSettings.ServerSettingsService).getSettings;
  const folder = path.join(
    settings.addProjectBaseDirectory || "~/projects",
    path.basename(repository.name),
  );
  const cloned = yield* repositories
    .cloneRepository(
      { remoteUrl: repository.remoteUrl, destinationPath: folder },
      { timeoutMs: null },
    )
    .pipe(
      Effect.mapError((cause) =>
        launchFailed(`Could not get ${repository.name}: ${cause.detail}`)(cause),
      ),
    );
  const id = yield* random.uuidV4();
  const project = yield* projects.create({
    commandId: CommandId.make(`team-space-project:${id}`),
    projectId: ProjectId.make(id),
    title: path.basename(repository.name),
    workspaceRoot: cloned.cwd,
  });
  return project.id;
});

const projectFor = Effect.fn("askTeamAgent.projectFor")(function* (channel: TeamChannel) {
  const { repository } = channel;
  if (repository === null) {
    const folders = yield* ManagedProjectFolders.ManagedProjectFolders;
    return (yield* folders.ensureScratchProject).projectId;
  }
  const shells = yield* (yield* ProjectService.ProjectService).listShells();
  const owned = shells.find(
    ({ repositoryIdentity }) =>
      repositoryIdentity != null && repositoryGroupingKeyOf(repositoryIdentity) === repository.key,
  );
  return owned?.id ?? (yield* cloneFor(repository));
});

const ownWorktree = Effect.fn("askTeamAgent.ownWorktree")(function* (workspaceRoot: string) {
  const git = yield* GitVcsDriver.GitVcsDriver;
  return yield* git.resolvePrimaryRemoteName(workspaceRoot).pipe(
    Effect.flatMap((remote) =>
      Effect.map(git.resolveDefaultBranchName(workspaceRoot, remote), (branch) =>
        branch === null
          ? ({ type: "root" } as const)
          : ({
              type: "worktree",
              baseRef: GitRefName.make(`${remote}/${branch}`),
              startFromOrigin: true,
            } as const),
      ),
    ),
    Effect.orElseSucceed(() => ({ type: "root" }) as const),
  );
});

const launch = Effect.fn("askTeamAgent.launch")(function* (
  channel: TeamChannel,
  question: TeamEntry,
  input: TeamSpaceAskAgentInput,
) {
  const team = yield* TeamSpace.TeamSpace;
  const random = yield* SecureRandom.SecureRandom;
  const projects = yield* ProjectService.ProjectService;
  const providers = yield* ProviderRegistry.ProviderRegistry;
  const launches = yield* ThreadLaunch.ThreadLaunchService;
  const environmentId = yield* (yield* ServerEnvironment.ServerEnvironment).getEnvironmentId;

  const projectId = yield* projectFor(channel);
  const project = yield* projects.getById(projectId).pipe(Effect.flatMap(Effect.fromOption));
  const settings = resolveProjectSettings(
    yield* (yield* ServerSettings.ServerSettingsService).getSettings,
    projectId,
    project,
  ).settings;
  const modelSelection =
    input.modelSelection ??
    resolveNewThreadModelSelection({
      defaultSelection: settings.defaultModelSelection,
      fallbackSelection: settings.fallbackModelSelection,
      providers: yield* providers.getProviders,
      settings,
      projectId,
      now: DateTime.toEpochMillis(yield* DateTime.now),
    }).selection;
  if (modelSelection == null) {
    return yield* new TeamSpaceError({
      reason: "no_model",
      message: "Connect Claude or Codex in Settings before asking an agent.",
    });
  }
  const id = yield* random.uuidV4();
  const title = firstLineTitle(input.text) ?? channel.name;
  const { threadId } = yield* launches.launch({
    commandId: CommandId.make(`team-space-ask:${id}`),
    threadId: ThreadId.make(id),
    projectId,
    title,
    generateTitle: true,
    modelSelection,
    runtimeMode: settings.defaultRuntimeMode,
    interactionMode: "default",
    workspaceStrategy:
      channel.repository === null ? { type: "root" } : yield* ownWorktree(project.workspaceRoot),
    initialMessage: { messageId: MessageId.make(id), text: input.text, attachments: [] },
    createdBy: "user",
    creationSource: "web",
  });
  yield* team
    .reportWork({
      channelId: channel.id,
      agent: modelSelection.instanceId,
      thread: { environmentId, threadId },
      title,
      text: "",
      status: "working",
      replyTo: question.id,
      pullRequests: [],
    })
    .pipe(Effect.catch((cause) => Effect.logWarning("the team was not told", { cause })));
  return { threadId };
});

export const askTeamAgent = Effect.fn("askTeamAgent")(function* (input: TeamSpaceAskAgentInput) {
  const team = yield* TeamSpace.TeamSpace;
  const { space } = yield* team.state;
  const channel = space?.channels.find(({ id }) => id === input.channelId);
  if (channel === undefined) {
    return yield* new TeamSpaceError({
      reason: "not_found",
      message: "That channel does not exist.",
    });
  }
  const question = yield* team.post({
    channelId: channel.id,
    kind: "message",
    text: input.text,
    agent: null,
  });
  const launching = yield* launch(channel, question, input).pipe(
    Effect.tapCause(() => Effect.ignore(team.remove(question.id))),
    Effect.mapError((cause) =>
      isTeamSpaceError(cause)
        ? cause
        : launchFailed("The agent could not start. Try again, or start a thread yourself.")(cause),
    ),
    Effect.forkDetach,
  );
  return yield* Fiber.join(launching);
});
