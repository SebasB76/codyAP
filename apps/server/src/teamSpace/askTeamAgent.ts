import { CommandId, MessageId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  type TeamChannel,
  type TeamEntry,
  type TeamSpaceAskAgentInput,
  TeamSpaceError,
} from "@t3tools/contracts/teamSpace";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";

import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import { firstLineTitle } from "../mcp/firstLineTitle.ts";
import * as ThreadLaunch from "../orchestration-v2/ThreadLaunchService.ts";
import * as TeamSpace from "./TeamSpace.ts";
import { launchFailure, ownWorktree, teamThreadSetup } from "./teamThreadSetup.ts";

const launch = Effect.fn("askTeamAgent.launch")(function* (
  channel: TeamChannel,
  question: TeamEntry,
  input: TeamSpaceAskAgentInput,
) {
  const team = yield* TeamSpace.TeamSpace;
  const random = yield* SecureRandom.SecureRandom;
  const launches = yield* ThreadLaunch.ThreadLaunchService;
  const environmentId = yield* (yield* ServerEnvironment.ServerEnvironment).getEnvironmentId;

  const { project, settings, modelSelection } = yield* teamThreadSetup(
    channel,
    input.modelSelection,
  );
  const id = yield* random.uuidV4();
  const title = firstLineTitle(input.text) ?? channel.name;
  yield* team.placeThread(ThreadId.make(id), channel.id);
  const { threadId } = yield* launches.launch({
    commandId: CommandId.make(`team-space-ask:${id}`),
    threadId: ThreadId.make(id),
    projectId: project.id,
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
      request: null,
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
    Effect.mapError(
      launchFailure("The agent could not start. Try again, or start a thread yourself."),
    ),
    Effect.forkDetach,
  );
  return yield* Fiber.join(launching);
});
