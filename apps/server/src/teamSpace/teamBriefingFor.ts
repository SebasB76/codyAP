import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import * as TeamSpace from "./TeamSpace.ts";

export const teamBriefingFor = Effect.fn("teamBriefingFor")(function* (
  cwd: string | null,
  threadId: ThreadId,
) {
  const team = yield* Effect.serviceOption(TeamSpace.TeamSpace);
  return Option.isNone(team) || cwd === null
    ? undefined
    : yield* team.value.briefing(cwd, threadId);
});
