import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import {
  TEAM_ENTRY_FILES_MAX,
  TEAM_FILE_BYTES_MAX,
  type TeamChannel,
  type TeamCustomer,
  type TeamEntry,
  type TeamSpaceError,
  type TeamSpaceSnapshot,
} from "@t3tools/contracts/teamSpace";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Mime from "effect/http/Mime";

import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../../../project/ProjectService.ts";
import { assignToSpecialist } from "../../../teamSpace/askTeamAgent.ts";
import { saveTeamFile } from "../../../teamSpace/teamFiles.ts";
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

const requiredChannel = Effect.fn("mcp.teamSpace.requiredChannel")(function* (
  space: TeamSpaceSnapshot,
  name: string | undefined,
) {
  return (
    (yield* channelNamed(space, name)) ??
    (yield* invalid(
      `This project has no channel. Pass \`channel\`: ${space.channels.map((one) => one.name).join(", ")}.`,
    ))
  );
});

const ownWork = Effect.fn("mcp.teamSpace.ownWork")(function* ({ entries }: TeamSpaceSnapshot) {
  const { thread } = yield* McpInvocationContext.McpInvocationContext;
  return entries.find(
    (candidate) => thread !== undefined && candidate.thread?.threadId === thread.threadId,
  );
});

const uploadFiles = Effect.fn("mcp.teamSpace.uploadFiles")(function* (
  paths: ReadonlyArray<string>,
) {
  if (paths.length > TEAM_ENTRY_FILES_MAX) {
    return yield* invalid(`Attach up to ${TEAM_ENTRY_FILES_MAX} files.`);
  }
  const team = yield* TeamSpace.TeamSpace;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* Effect.forEach(paths, (file) =>
    fs.stat(file).pipe(
      Effect.filterOrFail(
        ({ size }) => size <= TEAM_FILE_BYTES_MAX,
        () => invalid(`${file} is over the size limit.`),
      ),
      Effect.andThen(fs.readFile(file)),
      Effect.catchTags({
        PlatformError: () => Effect.fail(invalid(`Could not read ${file}.`)),
      }),
      Effect.flatMap((content) =>
        team
          .upload({
            name: path.basename(file),
            mimeType: Option.getOrElse(Mime.getType(file), () => "application/octet-stream"),
            content,
          })
          .pipe(Effect.mapError(toFailure)),
      ),
      Effect.map(({ id }) => id),
    ),
  );
});

const EMPTY_CUSTOMER = {
  stage: "lead",
  phone: null,
  place: null,
  objection: null,
  nextStep: null,
  nextStepOn: null,
  nextStepBy: null,
  source: null,
  notes: "",
} as const;

const matches = (customer: TeamCustomer, query: string) =>
  [customer.name, customer.place, customer.objection, customer.nextStep, customer.notes]
    .join(" ")
    .toLowerCase()
    .includes(query.trim().toLowerCase());

const customerNamed = (
  { customers }: TeamSpaceSnapshot,
  channelId: TeamChannel["id"],
  said: string | undefined,
) => {
  const wanted = said?.trim().toLowerCase();
  return customers.find(
    (customer) =>
      customer.id === wanted ||
      (customer.channelId === channelId && customer.name.toLowerCase() === wanted),
  );
};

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
  ...(entry.files.length === 0 ? {} : { files: entry.files.map(({ id, name }) => ({ id, name })) }),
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
    ({ kind, text, channel: name, files }) =>
      Effect.gen(function* () {
        const team = yield* TeamSpace.TeamSpace;
        const { thread } = yield* McpInvocationContext.McpInvocationContext;
        const space = yield* readSpace;
        const channel = yield* requiredChannel(space, name);
        const work = yield* ownWork(space);
        const specialistId = work?.specialistId ?? undefined;
        const partOf =
          kind === "goal"
            ? work?.id
            : kind === "task"
              ? space.entries.find(
                  (entry) =>
                    entry.kind === "goal" && entry.status === "open" && entry.replyTo === work?.id,
                )?.id
              : undefined;
        if (kind === "memory" && specialistId === undefined) {
          return yield* invalid("Only a specialist can save a memory. Use a decision or a task.");
        }
        const attached = yield* uploadFiles(files ?? []);
        const entry = yield* team
          .post({
            channelId: channel.id,
            kind,
            text,
            files: attached,
            ...(specialistId === undefined ? {} : { specialistId }),
            ...(partOf === undefined ? {} : { partOf }),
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
        const space = yield* readSpace;
        const { channels } = space;
        const entry = yield* ownWork(space);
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
            specialistId: null,
            assignedBy: null,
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
  t3_team_request_approval: McpToolAccess.writes(
    ({ title, text, action, recipient, phone, customer, replaces, files }) =>
      Effect.gen(function* () {
        const team = yield* TeamSpace.TeamSpace;
        const space = yield* readSpace;
        const work = yield* ownWork(space);
        if (work === undefined) {
          return yield* invalid("The team does not follow this thread. Ask in your reply only.");
        }
        const { id } = yield* team
          .requestApproval({
            workId: work.id,
            title,
            text,
            action,
            recipient: recipient ?? null,
            phone: phone ?? null,
            customerId: customerNamed(space, work.channelId, customer ?? recipient)?.id ?? null,
            replaces: replaces ?? null,
            files: yield* uploadFiles(files ?? []),
          })
          .pipe(Effect.mapError(toFailure));
        return { id };
      }),
    { linkedCallers },
  ),
  t3_team_customers: McpToolAccess.reads(({ channel: name, query }) =>
    Effect.gen(function* () {
      const space = yield* readSpace;
      const channel = yield* channelNamed(space, name);
      return {
        customers: space.customers.filter(
          (customer) =>
            (channel === undefined ||
              channel.repository === null ||
              customer.channelId === channel.id) &&
            (query === undefined || matches(customer, query)),
        ),
      };
    }),
  ),
  t3_team_save_customer: McpToolAccess.writes(
    ({ id, channel: channelName, name, ...changes }) =>
      Effect.gen(function* () {
        const team = yield* TeamSpace.TeamSpace;
        const { thread } = yield* McpInvocationContext.McpInvocationContext;
        const space = yield* readSpace;
        const known = space.customers.find((customer) => customer.id === id);
        if (id !== undefined && known === undefined) {
          return yield* invalid("That customer does not exist. Read them with t3_team_customers.");
        }
        const customerName = name ?? known?.name;
        if (customerName === undefined) return yield* invalid("A new customer needs a `name`.");
        const channelId =
          known !== undefined && channelName === undefined
            ? known.channelId
            : (yield* requiredChannel(space, channelName)).id;
        const {
          id: _id,
          channelId: _channelId,
          updatedBy: _updatedBy,
          createdAt: _createdAt,
          updatedAt: _updatedAt,
          ...details
        } = known ?? {
          ...EMPTY_CUSTOMER,
          id,
          channelId,
          updatedBy: null,
          createdAt: "",
          updatedAt: "",
        };
        return yield* team
          .saveCustomer({
            id: id ?? null,
            channelId,
            details: { ...details, ...changes, name: customerName },
            agent: thread?.providerInstanceId ?? "agent",
          })
          .pipe(Effect.mapError(toFailure));
      }),
    { linkedCallers },
  ),
  t3_team_assign: McpToolAccess.writes(
    ({ specialist, request }) =>
      Effect.gen(function* () {
        const { thread } = yield* McpInvocationContext.McpInvocationContext;
        if (thread === undefined) {
          return yield* invalid("The team does not follow this thread, so it cannot assign.");
        }
        const { threadId } = yield* assignToSpecialist({
          from: thread.threadId,
          handle: specialist,
          text: request,
        }).pipe(Effect.mapError(toFailure));
        return { threadId };
      }),
    { linkedCallers },
  ),
  t3_team_file: McpToolAccess.reads(({ id }) =>
    saveTeamFile(id).pipe(
      Effect.map((path) => ({ path })),
      Effect.mapError(toFailure),
    ),
  ),
});
