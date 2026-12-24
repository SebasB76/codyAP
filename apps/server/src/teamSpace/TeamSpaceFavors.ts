import { CommandId, MessageId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import type { OrchestratorMcpImportedMessage } from "@t3tools/contracts/orchestratorMcp";
import { TeamSpaceError } from "@t3tools/contracts/teamSpace";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as HandoffGit from "../peer/handoff/HandoffGit.ts";
import * as ProjectService from "../project/ProjectService.ts";
import { forkParked } from "../serverActivation.ts";
import type { TeamFavor, TeamFavorEvent, TeamFavorOutcome, TeamHandover } from "./protocol.ts";
import { answerText, openRequest, type TeamQuestions, writtenRequestId } from "./teamQuestions.ts";
import * as TeamSpace from "./TeamSpace.ts";

const HANDED_MESSAGES = 400;
const HANDED_MESSAGE_LENGTH = 60_000;
const HANDED_LENGTH = 1_000_000;

const isTeamSpaceError = Schema.is(TeamSpaceError);

const refuse = (reason: TeamSpaceError["reason"], message: string) =>
  new TeamSpaceError({ reason, message });

const alreadyAnswered = refuse("already_answered", "That question was already answered.");

const questionMessage = (
  questions: TeamQuestions,
  createdAt: string,
): ReadonlyArray<OrchestratorMcpImportedMessage> =>
  questions.length === 0
    ? []
    : [
        {
          role: "assistant",
          text: questions
            .map(({ question, options }) =>
              [question, ...options.map(({ label }) => `- ${label}`)].join("\n"),
            )
            .join("\n\n"),
          createdAt,
        },
      ];

export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const team = yield* TeamSpace.TeamSpace;
    if (!team.joined) return;
    const threads = yield* ThreadManagement.ThreadManagementService;
    const projects = yield* ProjectService.ProjectService;
    const git = yield* HandoffGit.HandoffGit;
    const fs = yield* FileSystem.FileSystem;
    const random = yield* SecureRandom.SecureRandom;
    const environmentId = yield* (yield* ServerEnvironment.ServerEnvironment).getEnvironmentId;

    const requestOf = Effect.fn("TeamSpaceFavors.requestOf")(function* (
      thread: OrchestrationV2ThreadShell,
    ) {
      const { space } = yield* team.state;
      const entry = space?.entries.find((candidate) => candidate.thread?.threadId === thread.id);
      return yield* openRequest(threads, thread, entry);
    });

    const answer = Effect.fn("TeamSpaceFavors.answer")(function* (
      thread: OrchestrationV2ThreadShell,
      { requestId, answers }: Extract<TeamFavor, { type: "answer" }>,
      by: string,
    ) {
      const request = yield* requestOf(thread);
      if (request?.id !== requestId) return yield* alreadyAnswered;
      if (request.questions.length === 0) {
        return yield* refuse("not_yours", "Only the owner of that agent can answer this.");
      }
      const id = yield* random.uuidV4();
      const commandId = CommandId.make(`team-space-answer:${id}`);
      const person = { createdBy: "user", creationSource: "web" } as const;
      if (thread.latestRunId !== null && requestId === writtenRequestId(thread.latestRunId)) {
        yield* threads.sendToThread({
          projectId: thread.projectId,
          commandId,
          threadId: thread.id,
          messageId: MessageId.make(id),
          text: `${by}: ${answerText(request.questions, answers)}`,
          attachments: [],
          mode: "queue",
          ...person,
        });
      } else {
        yield* threads.dispatch({
          type: "runtime-request.respond",
          commandId,
          threadId: thread.id,
          requestId,
          answers,
          ...person,
        });
      }
      return { type: "answered" } satisfies TeamFavorOutcome;
    });

    const conversationOf = Effect.fn("TeamSpaceFavors.conversationOf")(function* (
      thread: OrchestrationV2ThreadShell,
    ) {
      const { messages } = yield* threads.getThreadRecords(thread.id, ["messages"], {
        messageRoles: ["user", "assistant"],
        recentMessageLimit: HANDED_MESSAGES,
      });
      let left = HANDED_LENGTH;
      const recent = messages.toReversed().flatMap((message) => {
        const text = message.text.trim().slice(0, HANDED_MESSAGE_LENGTH);
        left -= text.length;
        return text === "" || message.streaming || left < 0
          ? []
          : [
              {
                role: message.role === "user" ? ("user" as const) : ("assistant" as const),
                text,
                createdAt: DateTime.formatIso(message.createdAt),
              },
            ];
      });
      const questions = (yield* requestOf(thread))?.questions ?? [];
      return [
        ...recent.toReversed(),
        ...questionMessage(questions, DateTime.formatIso(yield* DateTime.now)),
      ];
    });

    const workOf = Effect.fn("TeamSpaceFavors.workOf")(function* (
      thread: OrchestrationV2ThreadShell,
      handoffId: string,
    ) {
      const project = yield* projects.getById(thread.projectId);
      const cwd = thread.worktreePath ?? Option.getOrUndefined(project)?.workspaceRoot;
      if (cwd === undefined || !(yield* git.canPack(cwd))) return null;
      const outDir = yield* fs.makeTempDirectoryScoped({ prefix: "team-handover-" });
      const { bundlePath, branch, tip, snapshot, lfs } = yield* git.pack({
        cwd,
        handoffId,
        outDir,
      });
      return {
        bundle: yield* fs.readFile(bundlePath),
        branch,
        tip,
        snapshot,
        lfs,
      } as TeamHandover["work"];
    }, Effect.scoped);

    const handOver = Effect.fn("TeamSpaceFavors.handOver")(function* (
      thread: OrchestrationV2ThreadShell,
    ) {
      const handoffId = yield* random.uuidV4();
      return {
        type: "handed-over",
        handover: {
          handoffId,
          title: thread.title,
          messages: yield* conversationOf(thread),
          work: yield* workOf(thread, handoffId),
        },
      } satisfies TeamFavorOutcome;
    });

    const fulfil = Effect.fn("TeamSpaceFavors.fulfil")(
      function* ({ thread: { threadId }, by, favor }: TeamFavorEvent) {
        const thread = yield* threads.getThreadShell(threadId);
        if (thread === null || thread.deletedAt !== null) {
          return yield* refuse("not_found", "That thread no longer exists.");
        }
        return yield* favor.type === "answer" ? answer(thread, favor, by) : handOver(thread);
      },
      Effect.catch((cause) =>
        Effect.succeed({
          type: "refused",
          error: isTeamSpaceError(cause)
            ? cause
            : refuse("internal", `Could not reach that work: ${cause.message}`),
        } satisfies TeamFavorOutcome),
      ),
    );

    yield* forkParked(
      team.favors.pipe(
        Stream.filter((event) => event.thread.environmentId === environmentId),
        Stream.mapEffect(
          (event) =>
            fulfil(event).pipe(
              Effect.flatMap((outcome) => team.settleFavor(event.id, outcome)),
              Effect.catchCause((cause) =>
                Effect.logWarning("could not do what a teammate asked", { cause }),
              ),
            ),
          { concurrency: 4 },
        ),
        Stream.runDrain,
      ),
    );
  }),
);
