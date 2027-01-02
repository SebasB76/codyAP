import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { type TeamSpaceTakeOverInput, TeamSpaceError } from "@t3tools/contracts/teamSpace";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as ThreadImport from "../orchestration-v2/ThreadImportService.ts";
import * as HandoffGit from "../peer/handoff/HandoffGit.ts";
import { resolveWorktreesDirectory } from "../worktreesDirectory.ts";
import type { TeamHandover } from "./protocol.ts";
import * as TeamSpace from "./TeamSpace.ts";
import { launchFailure, teamThreadSetup } from "./teamThreadSetup.ts";

const LFS_POINTERS =
  " Its Git LFS files arrived as pointers: tell the user before you rely on them.";

const applyWork = Effect.fn("takeOverTeamWork.applyWork")(function* (
  { project, settings }: Effect.Success<ReturnType<typeof teamThreadSetup>>,
  work: NonNullable<TeamHandover["work"]>,
  handoffId: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const git = yield* HandoffGit.HandoffGit;
  const { worktreesDir } = yield* ServerConfig.ServerConfig;
  const parent = resolveWorktreesDirectory(
    settings.worktreesDirectory,
    worktreesDir,
    path,
    yield* HostProcess.HomeDirectory,
  );
  if (parent === null) {
    return yield* new TeamSpaceError({
      reason: "launch_failed",
      message: "This server's worktree folder is not usable. Fix it in Settings → Storage.",
    });
  }
  const worktreePath = path.join(
    parent,
    path.basename(project.workspaceRoot),
    `team-${handoffId.slice(0, 8)}`,
  );
  const bundlePath = path.join(
    yield* fs.makeTempDirectoryScoped({ prefix: "team-handover-" }),
    "work.bundle",
  );
  yield* fs.writeFile(bundlePath, work.bundle);
  const { branch, undo } = yield* git.apply({
    repoRoot: project.workspaceRoot,
    worktreePath,
    handoffId,
    bundlePath,
    branch: work.branch,
    tip: work.tip,
    snapshot: work.snapshot,
    submodules: settings.worktreeSubmodules,
  });
  return { worktreePath, branch, undo } satisfies ThreadImport.ImportedWorkspace;
}, Effect.scoped);

export const takeOverTeamWork = Effect.fn("takeOverTeamWork")(function* ({
  id,
}: TeamSpaceTakeOverInput) {
  const team = yield* TeamSpace.TeamSpace;
  const imports = yield* ThreadImport.ThreadImportService;
  const digest = yield* Digest.Digest;
  const environmentId = yield* (yield* ServerEnvironment.ServerEnvironment).getEnvironmentId;
  const context = yield* Effect.context<
    FileSystem.FileSystem | HandoffGit.HandoffGit | Path.Path | ServerConfig.ServerConfig
  >();
  const { space } = yield* team.state;
  const entry = space?.entries.find((candidate) => candidate.id === id);
  const channel = space?.channels.find((candidate) => candidate.id === entry?.channelId);
  if (entry == null || entry.thread === null || channel === undefined) {
    return yield* new TeamSpaceError({ reason: "not_found", message: "That work is gone." });
  }
  const origin = entry.thread;
  const { member } = entry.author;

  const taking = yield* Effect.gen(function* () {
    const setup = yield* teamThreadSetup(channel, undefined);
    const { handoffId, title, messages, work } = yield* team.takeOver(id);
    const source = { ...origin, handoffId };
    yield* team.placeThread(yield* ThreadImport.importedThreadId(digest, source), {
      channelId: channel.id,
      specialistId: entry.specialistId,
      assignedBy: null,
    });
    const { threadId } = yield* imports.importThread({
      source,
      projectId: setup.project.id,
      title,
      modelSelection: setup.modelSelection,
      runtimeMode: setup.settings.defaultRuntimeMode,
      interactionMode: "default",
      linkOrigin: undefined,
      messages,
      continuationPrompt: `This thread was ${member}'s. Your user took it over, with its conversation${work === null ? "" : `, its branch and ${member}'s uncommitted changes`}. Say in two sentences where it stands, then continue where it left off.${work?.lfs === true ? LFS_POINTERS : ""}`,
      ...(work === null
        ? {}
        : {
            workspace: () => applyWork(setup, work, handoffId).pipe(Effect.provideContext(context)),
          }),
    });
    yield* team
      .reportWork({
        channelId: channel.id,
        agent: setup.modelSelection.instanceId,
        thread: { environmentId, threadId },
        title,
        text: "",
        status: "working",
        replyTo: entry.id,
        pullRequests: entry.pullRequests,
        request: null,
        specialistId: entry.specialistId,
        assignedBy: null,
      })
      .pipe(Effect.catch((cause) => Effect.logWarning("the team was not told", { cause })));
    return { threadId: ThreadId.make(threadId) };
  }).pipe(
    Effect.mapError((cause) =>
      launchFailure(`Could not take over the work: ${cause.message}`)(cause),
    ),
    Effect.forkDetach,
  );
  return yield* Fiber.join(taking);
});
