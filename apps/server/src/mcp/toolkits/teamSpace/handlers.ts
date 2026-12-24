import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import type {
  TeamChannel,
  TeamEntry,
  TeamSpaceError,
  TeamSpaceSnapshot,
} from "@t3tools/contracts/teamSpace";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../../../project/ProjectService.ts";
import * as TeamSpace from "../../../teamSpace/TeamSpace.ts";
import { clip } from "../../../teamSpace/teamBriefing.ts";
import { writtenRequestId } from "../../../teamSpace/teamQuestions.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { TeamSpaceToolkit } from "./tools.ts";

const RECENT_NOTES = 40;
const LISTED_TEXT_MAX = 600;

const linkedCallers = { refused: "write to this environment's team space" } as const;

const toFailure = (error: TeamSpaceError) =>
  new OrchestratorMcpFailure({
    code: error.reason === "offline" ? "orchestration_error" : "invalid_request",
    message: error.message,
  });

const invalid = (message: string) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message });

const readSpace = Effect.gen(function* () {
  const { space } = yield* (yield* TeamSpace.TeamSpace).state;
  return (
    space ??
    (yield* new OrchestratorMcpFailure({
      code: "orchestration_error",
      message: "The team space does not answer right now.",
    }))
  );
});

const ownChannel = Effect.fn("mcp.teamSpace.ownChannel")(function* () {
  const { thread } = yield* McpInvocationContext.McpInvocationContext;
  if (thread === undefined) return undefined;
  const team = yield* TeamSpace.TeamSpace;
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const projects = yield* ProjectService.ProjectService;
  const shell = yield* threads
    .getThreadShell(thread.threadId)
    .pipe(Effect.orElseSucceed(() => null));
  if (shell === null) return undefined;
  const state = yield* team.state;
  const reported = state.space?.entries.find((entry) => entry.thread?.threadId === shell.id);
  if (reported !== undefined) {
    return state.space?.channels.find(({ id }) => id === reported.channelId);
  }
  const project = yield* projects
    .getShell(shell.projectId)
    .pipe(Effect.orElseSucceed(() => Option.none()));
  return TeamSpace.channelFollowing(state, Option.getOrUndefined(project)?.repositoryIdentity);
});

const channelNamed = Effect.fn("mcp.teamSpace.channelNamed")(function* (
  space: TeamSpaceSnapshot,
  name: string | undefined,
) {
  if (name === undefined) return yield* ownChannel();
  const channel = space.channels.find((candidate) => candidate.name === name.replace(/^#/, ""));
  return (
    channel ??
    (yield* invalid(
      `There is no #${name}. Channels: ${space.channels.map((one) => one.name).join(", ")}.`,
    ))
  );
});

const toNote = ({ channels }: TeamSpaceSnapshot, entry: TeamEntry, text: string = entry.text) => ({
  id: entry.id,
  channel: channels.find((channel) => channel.id === entry.channelId)?.name ?? "",
  kind: entry.kind,
  status: entry.status,
  by:
    entry.author.agent === null
      ? entry.author.member
      : `${entry.author.member}'s ${entry.author.agent}`,
  ...(entry.title === null ? {} : { title: entry.title }),
  text,
  ...(entry.pullRequests.length === 0
    ? {}
    : {
        pullRequests: entry.pullRequests.map(({ url, state }) =>
          state === null ? url : `${url} (${state})`,
        ),
      }),
  at: entry.updatedAt,
});

const relevant = ({ entries }: TeamSpaceSnapshot, channel: TeamChannel) => {
  const inChannel = entries.filter((entry) => entry.channelId === channel.id);
  const recent = new Set(inChannel.slice(-RECENT_NOTES));
  return inChannel.filter((entry) => entry.status === "open" || recent.has(entry));
};

export const layer = McpToolAccess.toLayer(TeamSpaceToolkit, {
  t3_team_read: McpToolAccess.reads(({ channel: name, query }) =>
    Effect.gen(function* () {
      const team = yield* TeamSpace.TeamSpace;
      const space = yield* readSpace;
      const channels = space.channels.map((channel) => ({
        name: channel.name,
        repository: channel.repository?.name ?? null,
      }));
      if (query !== undefined && query.trim() !== "") {
        const channel = name === undefined ? undefined : yield* channelNamed(space, name);
        const found = yield* team
          .search({ query, ...(channel === undefined ? {} : { channelId: channel.id }) })
          .pipe(Effect.mapError(toFailure));
        return {
          channel: channel?.name ?? null,
          channels,
          notes: found.map((entry) => toNote(space, entry)),
        };
      }
      const channel = yield* channelNamed(space, name);
      return {
        channel: channel?.name ?? null,
        channels,
        notes:
          channel === undefined
            ? []
            : relevant(space, channel).map((entry) =>
                toNote(space, entry, clip(entry.text, LISTED_TEXT_MAX)),
              ),
      };
    }),
  ),
  t3_team_write: McpToolAccess.writes(
    ({ kind, text, channel: name }) =>
      Effect.gen(function* () {
        const team = yield* TeamSpace.TeamSpace;
        const { thread } = yield* McpInvocationContext.McpInvocationContext;
        const space = yield* readSpace;
        const channel = yield* channelNamed(space, name);
        if (channel === undefined) {
          return yield* invalid(
            `This project has no channel. Pass \`channel\`: ${space.channels.map((one) => one.name).join(", ")}.`,
          );
        }
        const entry = yield* team
          .post({
            channelId: channel.id,
            kind,
            text,
            agent: thread?.providerInstanceId ?? "agent",
          })
          .pipe(Effect.mapError(toFailure));
        return toNote(space, entry);
      }),
    { linkedCallers },
  ),
  t3_team_ask: McpToolAccess.writes(
    ({ question, options }) =>
      Effect.gen(function* () {
        const team = yield* TeamSpace.TeamSpace;
        const threads = yield* ThreadManagementService.ThreadManagementService;
        const { thread } = yield* McpInvocationContext.McpInvocationContext;
        const { channels, entries } = yield* readSpace;
        const entry = entries.find(
          (candidate) => thread !== undefined && candidate.thread?.threadId === thread.threadId,
        );
        const shell =
          thread === undefined
            ? null
            : yield* threads.getThreadShell(thread.threadId).pipe(Effect.orElseSucceed(() => null));
        if (entry?.thread == null || shell === null || shell.latestRunId === null) {
          return yield* invalid("The team does not follow this thread. Ask in your reply only.");
        }
        yield* team
          .reportWork({
            channelId: entry.channelId,
            agent: shell.providerInstanceId,
            thread: entry.thread,
            title: shell.title,
            text: entry.text,
            status: "waiting",
            replyTo: null,
            pullRequests: entry.pullRequests,
            request: {
              id: writtenRequestId(shell.latestRunId),
              questions: [{ id: "answer", header: "Question", question, options }],
            },
          })
          .pipe(Effect.mapError(toFailure));
        return { channel: channels.find(({ id }) => id === entry.channelId)?.name ?? "" };
      }),
    { linkedCallers },
  ),
  t3_team_update: McpToolAccess.writes(
    (input) =>
      Effect.gen(function* () {
        const team = yield* TeamSpace.TeamSpace;
        const space = yield* readSpace;
        const entry = yield* team.update(input).pipe(Effect.mapError(toFailure));
        return toNote(space, entry);
      }),
    { linkedCallers },
  ),
});
