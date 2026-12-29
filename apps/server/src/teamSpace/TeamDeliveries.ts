import { CommandId, MessageId } from "@t3tools/contracts/baseSchemas";
import {
  TEAM_ENTRY_TEXT_MAX,
  type TeamEntry,
  type TeamEntryId,
  type TeamSpaceSnapshot,
  type TeamThreadRef,
} from "@t3tools/contracts/teamSpace";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import { forkParked } from "../serverActivation.ts";
import { clip } from "./teamBriefing.ts";
import { withTeamFiles } from "./teamFiles.ts";
import * as TeamSpace from "./TeamSpace.ts";
import { specialistName } from "./teamSpecialistBriefs.ts";

const SETTLE_WINDOW = "300 millis";
const RESULT_MAX = 1_800;

interface Delivery {
  readonly key: string;
  readonly thread: TeamThreadRef;
  readonly ids: ReadonlyArray<TeamEntryId>;
  readonly text: string;
  readonly files: TeamEntry["files"];
}

const AFTER_APPROVAL = {
  message: "A teammate sends it. Do not send it yourself.",
  publish: "Go ahead with exactly this and nothing more.",
  release: "Go ahead with exactly this and nothing more.",
  money: "A teammate does it. Do not move any money yourself.",
  other: "Go ahead with exactly this and nothing more.",
} as const;

const verdictText = ({ title, text, approval }: TeamEntry) => {
  const verdict = approval?.verdict;
  if (approval === null || verdict == null) return undefined;
  const comment = verdict.comment === null ? "" : ` They said: ${verdict.comment}`;
  switch (verdict.outcome) {
    case "approved":
      return `${verdict.member} approved "${title}".${comment} ${AFTER_APPROVAL[approval.action]} The approved text:\n\n${text}`;
    case "changes":
      return `${verdict.member} wants changes in "${title}".${comment} Prepare it again and ask for approval again.`;
    case "rejected":
      return `${verdict.member} rejected "${title}".${comment} Do not do it.`;
    case "replaced":
      return undefined;
  }
};

const resultLine = (space: TeamSpaceSnapshot, work: TeamEntry) => {
  const specialist = space.specialists.find(({ id }) => id === work.specialistId);
  const undecided = space.entries.filter(
    ({ kind, status, replyTo }) => kind === "approval" && status === "open" && replyTo === work.id,
  );
  return [
    `## ${specialist === undefined ? "Agent" : specialistName(specialist)}: ${work.title ?? ""} (${work.status})`,
    clip(work.text, RESULT_MAX),
    ...undecided.map(({ title }) => `Waits for the team's approval: ${title}`),
    ...work.pullRequests.map(({ url }) => url),
  ].join("\n");
};

const deliveriesOf = (
  space: TeamSpaceSnapshot,
  isOwn: (work: TeamEntry) => boolean,
): ReadonlyArray<Delivery> => {
  const byId = new Map(space.entries.map((entry) => [entry.id, entry]));
  const pending = space.entries.filter(({ delivery }) => delivery === "pending");
  const direct = pending.flatMap((entry): ReadonlyArray<Delivery> => {
    const work = entry.replyTo === null ? undefined : byId.get(entry.replyTo);
    if (work?.thread == null || !isOwn(work) || entry.kind === "work") return [];
    const said =
      entry.author.member === space.me ? entry.text : `${entry.author.member}: ${entry.text}`;
    const text = entry.kind === "approval" ? verdictText(entry) : said;
    return text === undefined
      ? []
      : [
          {
            key: entry.id,
            thread: work.thread,
            ids: [entry.id],
            text,
            files: entry.kind === "approval" ? [] : entry.files,
          },
        ];
  });
  const leads = new Set(
    pending.flatMap(({ kind, assignedBy }) =>
      kind === "work" && assignedBy !== null ? [assignedBy] : [],
    ),
  );
  const results = [...leads].flatMap((leadId): ReadonlyArray<Delivery> => {
    const lead = byId.get(leadId);
    const assigned = space.entries.filter(({ assignedBy }) => assignedBy === leadId);
    if (lead?.thread == null || !isOwn(lead)) return [];
    if (assigned.some(({ status }) => status === "working" || status === "waiting")) return [];
    const finished = assigned.filter(({ delivery }) => delivery === "pending");
    return [
      {
        key: finished.map(({ id, updatedAt }) => `${id}@${updatedAt}`).join(","),
        thread: lead.thread,
        ids: finished.map(({ id }) => id),
        text: `Your specialists' results:\n\n${finished.map((work) => resultLine(space, work)).join("\n\n")}`.slice(
          0,
          TEAM_ENTRY_TEXT_MAX * 2,
        ),
        files: [],
      },
    ];
  });
  return [...direct, ...results];
};

export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const team = yield* TeamSpace.TeamSpace;
    if (!team.joined) return;
    const threads = yield* ThreadManagement.ThreadManagementService;
    const environmentId = yield* (yield* ServerEnvironment.ServerEnvironment).getEnvironmentId;
    const sent = new Set<string>();

    const deliver = Effect.fn("TeamDeliveries.deliver")(
      function* ({ key, thread: { threadId }, ids, text, files }: Delivery) {
        const thread = sent.has(key) ? null : yield* threads.getThreadShell(threadId);
        if (thread !== null && thread.deletedAt === null && thread.archivedAt === null) {
          yield* threads.sendToThread({
            projectId: thread.projectId,
            commandId: CommandId.make(`team-delivery:${key}`),
            threadId,
            messageId: MessageId.make(`team-delivery:${key}`),
            text: yield* withTeamFiles(text, files),
            attachments: [],
            mode: "queue",
            createdBy: "user",
            creationSource: "web",
          });
        }
        sent.add(key);
        yield* team.settleDeliveries(ids);
      },
      Effect.catchCause((cause) =>
        Effect.logWarning("a thread did not get what the team sent it", { cause }),
      ),
    );

    const deliverPending = Effect.gen(function* () {
      const { connected, space } = yield* team.state;
      if (!connected || space === null) return;
      const due = deliveriesOf(
        space,
        (work) => work.author.member === space.me && work.thread?.environmentId === environmentId,
      );
      yield* Effect.forEach(due, deliver, { discard: true });
    });

    yield* forkParked(
      team.events.pipe(
        Stream.filter(({ type }) => type === "entry" || type === "snapshot"),
        Stream.groupedWithin(256, SETTLE_WINDOW),
        Stream.runForEach(() => deliverPending),
      ),
    );
  }),
);
