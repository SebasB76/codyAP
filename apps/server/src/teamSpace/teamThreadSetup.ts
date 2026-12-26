import { CommandId, GitRefName, ProjectId } from "@t3tools/contracts/baseSchemas";
import { repositoryGroupingKeyOf } from "@t3tools/contracts/environment";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import {
  type TeamChannel,
  type TeamRepository,
  TeamSpaceError,
} from "@t3tools/contracts/teamSpace";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import * as ManagedProjectFolders from "../project/ManagedProjectFolders.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as Repositories from "../sourceControl/SourceControlRepositoryService.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";

const isTeamSpaceError = Schema.is(TeamSpaceError);

export const launchFailure = (message: string) => (cause: unknown) =>
  isTeamSpaceError(cause) ? cause : new TeamSpaceError({ reason: "launch_failed", message, cause });

const cloneFor = Effect.fn("teamThreadSetup.cloneFor")(function* (repository: TeamRepository) {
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
        launchFailure(`Could not get ${repository.name}: ${cause.detail}`)(cause),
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

const projectFor = Effect.fn("teamThreadSetup.projectFor")(function* (channel: TeamChannel) {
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

export const ownWorktree = Effect.fn("teamThreadSetup.ownWorktree")(function* (
  workspaceRoot: string,
) {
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

export const teamThreadSetup = Effect.fn("teamThreadSetup")(function* (
  channel: TeamChannel,
  chosen: ModelSelection | undefined,
) {
  const projects = yield* ProjectService.ProjectService;
  const providers = yield* ProviderRegistry.ProviderRegistry;
  const projectId = yield* projectFor(channel);
  const project = yield* projects.getById(projectId).pipe(Effect.flatMap(Effect.fromOption));
  const settings = resolveProjectSettings(
    yield* (yield* ServerSettings.ServerSettingsService).getSettings,
    projectId,
    project,
  ).settings;
  const modelSelection =
    chosen ??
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
  return { project, settings, modelSelection };
});
