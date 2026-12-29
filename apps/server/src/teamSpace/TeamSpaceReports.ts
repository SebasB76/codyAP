import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  type OrchestrationV2DomainEvent,
  type OrchestrationV2ThreadShell,
  isListedThreadLineage,
} from "@t3tools/contracts/orchestrationV2";
import {
  TEAM_ENTRY_TEXT_MAX,
  type TeamPullRequest,
  type TeamSpaceSnapshot,
  type TeamWorkStatus,
} from "@t3tools/contracts/teamSpace";
import { graphemePrefix } from "@t3tools/shared/graphemes";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";

import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../project/ProjectService.ts";
import { forkParked } from "../serverActivation.ts";
import { openRequest } from "./teamQuestions.ts";
import * as TeamSpace from "./TeamSpace.ts";

const SETTLE_WINDOW = "400 millis";

const REPORTED_EVENTS: ReadonlySet<OrchestrationV2DomainEvent["type"]> = new Set([
  "run.created",
  "run.updated",
  "runtime-request.updated",
  "thread.metadata-updated",
  "thread.pull-request-link-updated",
  "thread.pull-request-synced",
]);

const workStatusOf = (thread: OrchestrationV2ThreadShell): TeamWorkStatus | undefined => {
  if (thread.pendingRuntimeRequest !== null) return "waiting";
  switch (thread.status) {
    case "idle":
      return undefined;
    case "completed":
      return "done";
    case "failed":
      return "failed";
    case "interrupted":
    case "cancelled":
      return thread.latestRunStopRequested === true ? "stopped" : "interrupted";
    default:
      return "working";
  }
};

const pullRequestsOf = (thread: OrchestrationV2ThreadShell): ReadonlyArray<TeamPullRequest> =>
  (thread.pullRequests ?? []).map(({ url, number, repository, snapshot }) => ({
    url,
    number,
    repository,
    title: snapshot?.title ?? null,
    state: snapshot === null ? null : snapshot.isDraft ? "draft" : snapshot.state,
  }));

const unfinishedThreads = (
  { entries }: TeamSpaceSnapshot,
  environmentId: EnvironmentId,
): ReadonlyArray<ThreadId> =>
  entries.flatMap(({ status, thread }) =>
    thread?.environmentId === environmentId && (status === "working" || status === "waiting")
      ? [thread.threadId]
      : [],
  );

const LOCAL_FILE_LINK =
  /(?<!!)\[([^\]]+)\]\((?:<(?:file:\/\/)?\/[^>]*>|(?:file:\/\/)?\/[^)\s]*)\)/g;

const withoutLocalLinks = (text: string) => text.replaceAll(LOCAL_FILE_LINK, "$1");

export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const team = yield* TeamSpace.TeamSpace;
    if (!team.joined) return;
    const engine = yield* Orchestrator.OrchestratorV2;
    const threads = yield* ThreadManagement.ThreadManagementService;
    const projects = yield* ProjectService.ProjectService;
    const environmentId = yield* (yield* ServerEnvironment.ServerEnvironment).getEnvironmentId;

    const replyOf = Effect.fn("TeamSpaceReports.replyOf")(function* (
      thread: OrchestrationV2ThreadShell,
    ) {
      if (thread.latestRunId === null) return "";
      const { turnItems } = yield* threads.getThreadRecords(thread.id, ["turnItems"], {
        turnItemRunId: thread.latestRunId,
      });
      const reply = turnItems.findLast(
        (item) => item.type === "assistant_message" && item.text.trim() !== "",
      );
      return reply?.type === "assistant_message"
        ? graphemePrefix(withoutLocalLinks(reply.text), TEAM_ENTRY_TEXT_MAX)
        : "";
    });

    const report = Effect.fn("TeamSpaceReports.report")(
      function* (threadId: ThreadId) {
        const thread = yield* threads.getThreadShell(threadId);
        if (thread === null || thread.deletedAt !== null) return;
        if (!isListedThreadLineage(thread.lineage)) return;
        const status = workStatusOf(thread);
        if (status === undefined) return;
        const state = yield* team.state;
        const known = state.space?.entries.find((entry) => entry.thread?.threadId === threadId);
        const project = yield* projects.getShell(thread.projectId);
        const channelId =
          known?.channelId ??
          TeamSpace.channelFollowing(state, Option.getOrUndefined(project)?.repositoryIdentity)?.id;
        if (channelId === undefined) return;
        const request = yield* openRequest(threads, thread, known);
        yield* team.reportWork({
          channelId,
          agent: thread.providerInstanceId,
          thread: { environmentId, threadId },
          title: thread.title,
          text: status === "working" ? "" : yield* replyOf(thread),
          status: request !== null && status === "done" ? "waiting" : status,
          replyTo: null,
          pullRequests: pullRequestsOf(thread),
          request,
          specialistId: null,
          assignedBy: null,
        });
      },
      (effect, threadId) =>
        effect.pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning("could not report work to the team space", { threadId, cause }),
          ),
        ),
    );

    const changed = engine.streamDomainEvents.pipe(
      Stream.filter((event) => REPORTED_EVENTS.has(event.type)),
      Stream.map((event) => event.threadId),
    );
    const unfinishedOnConnect = team.events.pipe(
      Stream.flatMap((event) =>
        Stream.fromIterable(
          event.type === "snapshot" ? unfinishedThreads(event.snapshot, environmentId) : [],
        ),
      ),
    );

    yield* forkParked(
      Stream.merge(changed, unfinishedOnConnect).pipe(
        Stream.groupedWithin(256, SETTLE_WINDOW),
        Stream.runForEach((batch) =>
          Effect.forEach(new Set(batch), report, { discard: true, concurrency: 4 }),
        ),
        Effect.catchCause((cause) => Effect.logWarning("team space reports stopped", { cause })),
      ),
    );
  }),
);
