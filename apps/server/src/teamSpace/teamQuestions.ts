import { type RunId, RuntimeRequestId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import type { ProviderUserInputAnswers } from "@t3tools/contracts/providerPolicy";
import type { TeamEntry, TeamRequest } from "@t3tools/contracts/teamSpace";
import * as Effect from "effect/Effect";

import type * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";

export type TeamQuestions = TeamRequest["questions"];

export const writtenRequestId = (runId: RunId) => RuntimeRequestId.make(`team-ask:${runId}`);

const providerQuestions = Effect.fn("teamQuestions.providerQuestions")(function* (
  threads: ThreadManagement.ThreadManagementService["Service"],
  threadId: ThreadId,
  requestId: RuntimeRequestId,
) {
  const { turnItems } = yield* threads.getThreadRecords(threadId, ["turnItems"], {
    turnItemTypes: ["user_input_request"],
  });
  return turnItems.flatMap((item): TeamQuestions =>
    item.type === "user_input_request" && item.requestId === requestId ? item.questions : [],
  );
});

export const openRequest = Effect.fn("teamQuestions.openRequest")(function* (
  threads: ThreadManagement.ThreadManagementService["Service"],
  thread: OrchestrationV2ThreadShell,
  known: TeamEntry | undefined,
) {
  const pending = thread.pendingRuntimeRequest;
  if (pending !== null) {
    const questions =
      pending.kind === "user_input" && pending.userOnly !== true
        ? yield* providerQuestions(threads, thread.id, pending.id)
        : [];
    return { id: pending.id, questions } satisfies TeamRequest;
  }
  return known?.request != null &&
    thread.latestRunId !== null &&
    known.request.id === writtenRequestId(thread.latestRunId)
    ? known.request
    : null;
});

const chosenLabels = (
  { id, options }: TeamQuestions[number],
  answers: ProviderUserInputAnswers,
): string =>
  [answers[id]]
    .flat()
    .flatMap((value) =>
      typeof value !== "string" || value === ""
        ? []
        : [options.find((option) => option.value === value)?.label ?? value],
    )
    .join(", ");

export const answerText = (questions: TeamQuestions, answers: ProviderUserInputAnswers) => {
  const [first, ...rest] = questions;
  if (first !== undefined && rest.length === 0) return chosenLabels(first, answers);
  return questions
    .map((question) => `${question.question} ${chosenLabels(question, answers)}`)
    .join("\n");
};
