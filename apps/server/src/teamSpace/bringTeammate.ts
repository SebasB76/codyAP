import { CommandId, MessageId } from "@t3tools/contracts/baseSchemas";
import type { TeamSpaceBringInput } from "@t3tools/contracts/teamSpace";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";

import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as TeamSpace from "./TeamSpace.ts";
import { refuse } from "./teamSpaceFailures.ts";

export const bringTeammate = Effect.fn("bringTeammate")(function* ({
  threadId,
  member,
}: TeamSpaceBringInput) {
  const team = yield* TeamSpace.TeamSpace;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const random = yield* SecureRandom.SecureRandom;
  const { space } = yield* team.state;
  if (space?.members.some(({ name }) => name === member) !== true) {
    return yield* refuse("not_found", `${member} is not on the team.`);
  }
  const thread = yield* threads.getThreadShell(threadId).pipe(Effect.orElseSucceed(() => null));
  if (thread === null) return yield* refuse("not_found", "That thread no longer exists.");
  const id = yield* random.uuidV4();
  yield* threads
    .sendToThread({
      projectId: thread.projectId,
      commandId: CommandId.make(`team-space-bring:${id}`),
      threadId,
      messageId: MessageId.make(id),
      text: `Bring @${member} into this. Post one message in the team's channel with \`t3_team_write\`, kind \`message\`, that starts with "@${member}": what we are doing, where it stands, what is already decided and what you need from them. A few plain lines, readable without this thread, in the language we use here.`,
      attachments: [],
      mode: "queue",
      createdBy: "user",
      creationSource: "web",
    })
    .pipe(Effect.mapError(() => refuse("launch_failed", "Your agent did not get the message.")));
});
