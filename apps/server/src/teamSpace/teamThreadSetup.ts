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
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import { expandHomePath } from "../os-jank.ts";
import * as ManagedProjectFolders from "../project/ManagedProjectFolders.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as RepositoryIdentityResolver from "../project/RepositoryIdentityResolver.ts";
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
  const identities = yield* RepositoryIdentityResolver.RepositoryIdentityResolver;
  const fs = yield* FileSystem.FileSystem;
  const base = yield* expandHomePath(settings.addProjectBaseDirectory || "~/projects");
  const usual = path.join(base, path.basename(repository.name));
  const taken = yield* fs.exists(usual).pipe(Effect.orElseSucceed(() => false));
  const present = taken
    ? yield* identities.resolve(usual).pipe(Effect.orElseSucceed(() => null))
    : null;
  const already = present !== null && repositoryGroupingKeyOf(present) === repository.key;
  const cloned = already
    ? { cwd: usual }
    : yield* repositories
        .cloneRepository(
          {
            remoteUrl: repository.remoteUrl,
            destinationPath: taken
              ? path.join(base, repository.name.replaceAll(/[\\/]+/g, "-"))
              : usual,
          },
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
  preferred: ModelSelection | null = null,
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
  const connected = yield* providers.getProviders;
  const runsHere = connected.some(
    ({ instanceId, enabled }) => enabled && instanceId === preferred?.instanceId,
  );
  const modelSelection =
    chosen ??
    (runsHere ? preferred : null) ??
    resolveNewThreadModelSelection({
      defaultSelection: settings.defaultModelSelection,
      fallbackSelection: settings.fallbackModelSelection,
      providers: connected,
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
