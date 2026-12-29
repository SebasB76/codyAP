import { CommandId, MessageId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type {
  TeamChannel,
  TeamEntry,
  TeamEntryId,
  TeamSpaceAskAgentInput,
  TeamSpecialistId,
} from "@t3tools/contracts/teamSpace";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";

import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import { firstLineTitle } from "../mcp/firstLineTitle.ts";
import * as ThreadLaunch from "../orchestration-v2/ThreadLaunchService.ts";
import { withTeamFiles } from "./teamFiles.ts";
import * as TeamSpace from "./TeamSpace.ts";
import { refuse } from "./teamSpaceFailures.ts";
import { launchFailure, ownWorktree, teamThreadSetup } from "./teamThreadSetup.ts";

const LEAD_AT_ONCE = 6;

interface TeamLaunch {
  readonly channel: TeamChannel;
  readonly text: string;
  readonly files: TeamEntry["files"];
  readonly replyTo: TeamEntryId | null;
  readonly specialistId: TeamSpecialistId | null;
  readonly assignedBy: TeamEntryId | null;
  readonly model: ModelSelection | undefined;
}

const cannotStart = launchFailure(
  "The agent could not start. Try again, or start a thread yourself.",
);

const launch = Effect.fn("askTeamAgent.launch")(function* ({
  channel,
  text,
  files,
  replyTo,
  specialistId,
  assignedBy,
  model,
}: TeamLaunch) {
  const team = yield* TeamSpace.TeamSpace;
  const random = yield* SecureRandom.SecureRandom;
  const launches = yield* ThreadLaunch.ThreadLaunchService;
  const environmentId = yield* (yield* ServerEnvironment.ServerEnvironment).getEnvironmentId;
  const { space } = yield* team.state;
  const specialist = space?.specialists.find(({ id }) => id === specialistId);

  const { project, settings, modelSelection } = yield* teamThreadSetup(
    channel,
    model,
    specialist?.model,
  );
  const id = yield* random.uuidV4();
  const title = firstLineTitle(text) ?? channel.name;
  const threadId = ThreadId.make(id);
  const workspaceStrategy =
    channel.repository === null
      ? ({ type: "root" } as const)
      : yield* ownWorktree(project.workspaceRoot);
  const request = yield* withTeamFiles(text, files);
  yield* team.placeThread(threadId, { channelId: channel.id, specialistId, assignedBy });
  const work = yield* team.reportWork({
    channelId: channel.id,
    agent: modelSelection.instanceId,
    thread: { environmentId, threadId },
    title,
    text: "",
    status: "working",
    replyTo,
    pullRequests: [],
    request: null,
    specialistId,
    assignedBy,
  });
  yield* launches
    .launch({
      commandId: CommandId.make(`team-space-ask:${id}`),
      threadId,
      projectId: project.id,
      title,
      generateTitle: true,
      modelSelection,
      runtimeMode: settings.defaultRuntimeMode,
      interactionMode: "default",
      workspaceStrategy,
      initialMessage: { messageId: MessageId.make(id), text: request, attachments: [] },
      createdBy: "user",
      creationSource: "web",
    })
    .pipe(Effect.onError(() => Effect.ignore(team.remove(work.id))));
  return { threadId };
});

export const askTeamAgent = Effect.fn("askTeamAgent")(function* (input: TeamSpaceAskAgentInput) {
  const team = yield* TeamSpace.TeamSpace;
  const { space } = yield* team.state;
  const channel = space?.channels.find(({ id }) => id === input.channelId);
  if (channel === undefined) return yield* refuse("not_found", "That channel does not exist.");
  const question = yield* team.post({
    channelId: channel.id,
    kind: "message",
    text: input.text,
    agent: null,
    ...(input.files === undefined ? {} : { files: input.files }),
    ...(input.specialistId === undefined ? {} : { specialistId: input.specialistId }),
  });
  const launching = yield* launch({
    channel,
    text: input.text,
    files: question.files,
    replyTo: question.id,
    specialistId: input.specialistId ?? null,
    assignedBy: null,
    model: input.modelSelection,
  }).pipe(
    Effect.tapCause(() => Effect.ignore(team.remove(question.id))),
    Effect.mapError(cannotStart),
    Effect.forkDetach,
  );
  return yield* Fiber.join(launching);
});

export const assignToSpecialist = Effect.fn("assignToSpecialist")(function* (input: {
  readonly from: ThreadId;
  readonly handle: string;
  readonly text: string;
}) {
  const team = yield* TeamSpace.TeamSpace;
  const { space } = yield* team.state;
  const lead = space?.entries.find((entry) => entry.thread?.threadId === input.from);
  const channel = space?.channels.find(({ id }) => id === lead?.channelId);
  if (space === null || lead === undefined || channel === undefined) {
    return yield* refuse("not_found", "The team does not follow this thread, so it cannot assign.");
  }
  if (lead.assignedBy !== null) {
    return yield* refuse("too_many", "You were assigned this part yourself. Finish it instead.");
  }
  const handle = input.handle.replace(/^@/, "").toLowerCase();
  const specialist = space.specialists.find((known) => known.handle === handle);
  if (specialist === undefined || !specialist.active || specialist.role === "lead") {
    const available = space.specialists
      .filter(({ active, role }) => active && role !== "lead")
      .map((known) => known.handle);
    return yield* refuse(
      "not_found",
      `@${handle} does not take work now. Available: ${available.join(", ")}.`,
    );
  }
  const working = space.entries.filter(
    ({ assignedBy, status }) => assignedBy === lead.id && status === "working",
  );
  if (working.length >= LEAD_AT_ONCE) {
    return yield* refuse(
      "too_many",
      `${LEAD_AT_ONCE} specialists already work for you. Wait for their results.`,
    );
  }
  return yield* launch({
    channel,
    text: input.text,
    files: [],
    replyTo: lead.replyTo,
    specialistId: specialist.id,
    assignedBy: lead.id,
    model: undefined,
  }).pipe(Effect.mapError(cannotStart));
});
