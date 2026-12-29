import {
  type RepositoryIdentity,
  repositoryGroupingDisplayNameOf,
  repositoryGroupingKeyOf,
} from "@t3tools/contracts/environment";
import {
  TEAM_CHANNEL_NAME_MAX,
  type TeamAuthor,
  type TeamChannel,
  type TeamChannelId,
  type TeamCustomer,
  type TeamEntry,
  type TeamEntryId,
  type TeamNoteKind,
  type TeamPullRequest,
  type TeamRepository,
  type TeamRoutine,
  type TeamSpaceSnapshot,
  type TeamSpecialist,
} from "@t3tools/contracts/teamSpace";
import { withoutRemoteUrlCredentials } from "@t3tools/shared/cloneUrl";

const GROUP_WINDOW_MS = 5 * 60_000;
const LONG_ANSWER_LINES = 10;
const LONG_ANSWER_LENGTH = 700;

export type TeamComposerMode = Exclude<TeamNoteKind, "goal" | "memory"> | "ask";
export type TeamSeenEntries = Readonly<Record<string, string>>;

export interface TeamTimelineRow {
  readonly entry: TeamEntry;
  readonly under: ReadonlyArray<TeamEntry>;
  readonly startsGroup: boolean;
}

export interface TeamTimelineDay {
  readonly key: string;
  readonly at: string;
  readonly rows: ReadonlyArray<TeamTimelineRow>;
}

const isLiveWork = (entry: TeamEntry) =>
  entry.kind === "work" && (entry.status === "working" || entry.status === "waiting");

export const isLongAnswer = (text: string) =>
  text.length > LONG_ANSWER_LENGTH || text.split("\n").length > LONG_ANSWER_LINES;

export const channelEntries = (
  entries: ReadonlyArray<TeamEntry>,
  channelId: TeamChannelId,
  found: ReadonlyArray<TeamEntry> = [],
): ReadonlyArray<TeamEntry> => {
  const loaded = entries.filter((entry) => entry.channelId === channelId);
  const known = new Set(loaded.map((entry) => entry.id));
  const older = found.filter((entry) => entry.channelId === channelId && !known.has(entry.id));
  return older.length === 0
    ? loaded
    : [...older, ...loaded].toSorted((a, b) => a.createdAt.localeCompare(b.createdAt));
};

const sameAuthor = (a: TeamAuthor, b: TeamAuthor) => a.member === b.member && a.agent === b.agent;

const dayKey = (iso: string) => {
  const date = new Date(iso);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
};

const continues = (previous: TeamTimelineRow | undefined, entry: TeamEntry) =>
  previous !== undefined &&
  previous.entry.kind === "message" &&
  entry.kind === "message" &&
  previous.under.length === 0 &&
  sameAuthor(previous.entry.author, entry.author) &&
  Date.parse(entry.createdAt) - Date.parse(previous.entry.createdAt) < GROUP_WINDOW_MS;

export const buildTimeline = (
  entries: ReadonlyArray<TeamEntry>,
): ReadonlyArray<TeamTimelineDay> => {
  const ids = new Set(entries.map((entry) => entry.id));
  const under = new Map<TeamEntryId, TeamEntry[]>();
  const roots: TeamEntry[] = [];
  const rootOf = new Map<TeamEntryId, TeamEntryId>();
  for (const entry of entries) {
    if (entry.replyTo === null || !ids.has(entry.replyTo)) {
      roots.push(entry);
      continue;
    }
    if (entry.kind === "message") continue;
    const root = rootOf.get(entry.replyTo) ?? entry.replyTo;
    rootOf.set(entry.id, root);
    const known = under.get(root);
    if (known) known.push(entry);
    else under.set(root, [entry]);
  }
  const days: Array<{ key: string; at: string; rows: TeamTimelineRow[] }> = [];
  for (const entry of roots) {
    const key = dayKey(entry.createdAt);
    let day = days.at(-1);
    if (day?.key !== key) {
      day = { key, at: entry.createdAt, rows: [] };
      days.push(day);
    }
    day.rows.push({
      entry,
      under: under.get(entry.id) ?? [],
      startsGroup: !continues(day.rows.at(-1), entry),
    });
  }
  return days;
};

export const holdsEntry = ({ entry, under }: TeamTimelineRow, id: string | undefined) =>
  entry.id === id || under.some((nested) => nested.id === id);

export const repliesTo = (entries: ReadonlyArray<TeamEntry>, { id }: TeamEntry) =>
  entries.filter(({ kind, replyTo }) => kind === "message" && replyTo === id);

export const shownWithin = (
  entries: ReadonlyArray<TeamEntry>,
  { id, kind, replyTo }: TeamEntry,
): TeamEntryId =>
  kind === "message" && replyTo !== null && entries.some((entry) => entry.id === replyTo)
    ? replyTo
    : id;

export const recentDays = (
  days: ReadonlyArray<TeamTimelineDay>,
  limit: number,
  focusId: string | undefined,
): { readonly days: ReadonlyArray<TeamTimelineDay>; readonly hidden: number } => {
  const rows = days.flatMap((day) => day.rows);
  const focusAt = rows.findIndex((row) => holdsEntry(row, focusId));
  const fromEnd = Math.max(0, rows.length - limit);
  const hidden = focusAt === -1 ? fromEnd : Math.min(fromEnd, focusAt);
  let skipped = 0;
  const shown = days.flatMap((day) => {
    const skip = Math.min(day.rows.length, hidden - skipped);
    skipped += skip;
    const [first, ...rest] = day.rows.slice(skip);
    if (first === undefined) return [];
    return [{ ...day, rows: [skip > 0 ? { ...first, startsGroup: true } : first, ...rest] }];
  });
  return { days: shown, hidden };
};

export interface TeamKnowledge {
  readonly goals: ReadonlyArray<TeamEntry>;
  readonly memories: ReadonlyArray<TeamEntry>;
  readonly decisions: ReadonlyArray<TeamEntry>;
  readonly pastDecisions: ReadonlyArray<TeamEntry>;
  readonly tasks: ReadonlyArray<TeamEntry>;
  readonly doneTasks: ReadonlyArray<TeamEntry>;
  readonly working: ReadonlyArray<TeamEntry>;
  readonly pullRequests: ReadonlyArray<{
    readonly pullRequest: TeamPullRequest;
    readonly entry: TeamEntry;
  }>;
}

export const teamKnowledge = (entries: ReadonlyArray<TeamEntry>): TeamKnowledge => {
  const newest = entries.toReversed();
  const notes = (kind: TeamNoteKind, status: "open" | "closed") =>
    newest.filter((entry) => entry.kind === kind && entry.status === status);
  const pullRequests = new Map<string, TeamKnowledge["pullRequests"][number]>();
  for (const entry of newest) {
    for (const pullRequest of entry.pullRequests) {
      if (!pullRequests.has(pullRequest.url)) {
        pullRequests.set(pullRequest.url, { pullRequest, entry });
      }
    }
  }
  return {
    goals: notes("goal", "open"),
    memories: notes("memory", "open"),
    decisions: notes("decision", "open"),
    pastDecisions: notes("decision", "closed"),
    tasks: notes("task", "open"),
    doneTasks: notes("task", "closed"),
    working: newest.filter(isLiveWork),
    pullRequests: [...pullRequests.values()].filter(
      ({ pullRequest: { state } }) => state === "open" || state === "draft",
    ),
  };
};

export const continuationOf = (entries: ReadonlyArray<TeamEntry>, { id }: TeamEntry) =>
  entries.find((entry) => entry.kind === "work" && entry.replyTo === id);

export const originOf = (entries: ReadonlyArray<TeamEntry>, { replyTo }: TeamEntry) =>
  replyTo === null
    ? undefined
    : entries.find((entry) => entry.kind === "work" && entry.id === replyTo);

export const localDay = (now: Date) =>
  [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");

const isActiveCustomer = ({ stage }: TeamCustomer) => stage !== "won" && stage !== "lost";

export const isDue = ({ nextStep, nextStepOn, stage }: TeamCustomer, today: string) =>
  nextStep !== null && nextStepOn !== null && nextStepOn <= today && stage !== "lost";

export const byNextStep = (customers: ReadonlyArray<TeamCustomer>) =>
  customers.toSorted(
    (a, b) =>
      Number(isActiveCustomer(b)) - Number(isActiveCustomer(a)) ||
      (a.nextStepOn ?? "9999").localeCompare(b.nextStepOn ?? "9999") ||
      a.name.localeCompare(b.name),
  );

const MEMBER_EDGE = "[\\p{L}\\p{N}_-]";

export const mentionsMember = (text: string, member: string) =>
  new RegExp(
    `(?<!${MEMBER_EDGE})@${member.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!${MEMBER_EDGE})`,
    "iu",
  ).test(text);

export const canBeSent = ({ approval }: TeamEntry) =>
  approval?.action === "message" &&
  approval.verdict?.outcome === "approved" &&
  approval.sentBy === null;

export const whatsAppUrl = (phone: string | null, text: string) => {
  const digits = (phone ?? "").replace(/\D/g, "").replace(/^00/, "");
  const reachable = digits.length >= 10 && !digits.startsWith("0");
  return `https://wa.me/${reachable ? digits : ""}?text=${encodeURIComponent(text)}`;
};

export interface TeamNow {
  readonly mentions: ReadonlyArray<TeamEntry>;
  readonly approvals: ReadonlyArray<TeamEntry>;
  readonly toSend: ReadonlyArray<TeamEntry>;
  readonly dueCustomers: ReadonlyArray<TeamCustomer>;
  readonly failedRoutines: ReadonlyArray<TeamRoutine>;
  readonly waiting: ReadonlyArray<TeamEntry>;
  readonly stuck: ReadonlyArray<TeamEntry>;
  readonly working: ReadonlyArray<TeamEntry>;
  readonly pullRequests: TeamKnowledge["pullRequests"];
}

export const teamNow = (
  { entries, customers, routines, me }: TeamSpaceSnapshot,
  seen: TeamSeenEntries,
  today: string,
): TeamNow => {
  const { working, pullRequests } = teamKnowledge(entries);
  const unattended = (...statuses: ReadonlyArray<TeamEntry["status"]>) =>
    entries
      .filter(
        (entry) => statuses.includes(entry.status) && continuationOf(entries, entry) === undefined,
      )
      .toSorted((a, b) => Number(b.author.member === me) - Number(a.author.member === me));
  return {
    mentions: entries.filter(
      (entry) =>
        entry.kind === "message" &&
        (entry.author.member !== me || entry.author.agent !== null) &&
        entry.createdAt > (seen[entry.channelId] ?? "") &&
        mentionsMember(entry.text, me),
    ),
    approvals: entries.filter(({ kind, status }) => kind === "approval" && status === "open"),
    toSend: entries.filter(canBeSent),
    dueCustomers: byNextStep(customers.filter((customer) => isDue(customer, today))),
    failedRoutines: routines.filter(({ failure, owner }) => failure !== null && owner === me),
    waiting: unattended("waiting"),
    stuck: unattended("failed", "interrupted"),
    working: working.filter((entry) => entry.status === "working"),
    pullRequests,
  };
};

export const neededCount = ({
  mentions,
  approvals,
  toSend,
  dueCustomers,
  failedRoutines,
  waiting,
  stuck,
}: TeamNow) =>
  mentions.length +
  approvals.length +
  toSend.length +
  dueCustomers.length +
  failedRoutines.length +
  waiting.length +
  stuck.length;

export const unreadChannels = (
  space: TeamSpaceSnapshot,
  seen: TeamSeenEntries,
): ReadonlySet<TeamChannelId> =>
  new Set(
    space.entries
      .filter(
        (entry) =>
          entry.author.member !== space.me && entry.createdAt > (seen[entry.channelId] ?? ""),
      )
      .map((entry) => entry.channelId),
  );

export const workingCounts = (
  entries: ReadonlyArray<TeamEntry>,
): ReadonlyMap<TeamChannelId, number> => {
  const counts = new Map<TeamChannelId, number>();
  for (const entry of entries) {
    if (isLiveWork(entry)) counts.set(entry.channelId, (counts.get(entry.channelId) ?? 0) + 1);
  }
  return counts;
};

export const latestEntryAt = (entries: ReadonlyArray<TeamEntry>) =>
  entries.reduce((latest, entry) => (entry.createdAt > latest ? entry.createdAt : latest), "");

const MENTION = /^\s*@(agent|claude|codex)(?![\p{L}\p{N}_-])[:,]?\s*/iu;

export type TeamAgentMention = "agent" | "claude" | "codex";

const plainName = (name: string) => channelNameFrom(name).normalize("NFD").replace(/\p{M}/gu, "");

export interface SpecialistNames {
  readonly specialist: TeamSpecialist;
  readonly label: string;
}

const SPECIALIST_MENTION = /(?<![\p{L}\p{N}_.@-])@([\p{L}\p{N}][\p{L}\p{M}\p{N}-]*)[:,]?/gu;

export const readSpecialistMention = (
  text: string,
  specialists: ReadonlyArray<SpecialistNames>,
): { readonly specialist: TeamSpecialist; readonly request: string } | null => {
  for (const match of text.matchAll(SPECIALIST_MENTION)) {
    const name = plainName(match[1]!);
    const found = specialists.find(
      ({ specialist, label }) => plainName(specialist.handle) === name || plainName(label) === name,
    );
    if (found !== undefined) {
      const leads = text.slice(0, match.index).trim() === "";
      return {
        specialist: found.specialist,
        request: (leads ? text.slice(match.index + match[0].length) : text).trim(),
      };
    }
  }
  return null;
};

const TYPING_MENTION = /(?:^|[\s(])@([\p{L}\p{M}\p{N}-]*)$/u;

export const mentionBeingTyped = (text: string, caret: number) => {
  const typed = TYPING_MENTION.exec(text.slice(0, caret))?.[1];
  return typed === undefined ? null : { typed, start: caret - typed.length - 1 };
};

export const matchesMention = (typed: string, ...names: ReadonlyArray<string>) =>
  names.some((name) => plainName(name).startsWith(plainName(typed)));

export const readAgentMention = (
  text: string,
): { readonly mention: TeamAgentMention; readonly request: string } | null => {
  const match = MENTION.exec(text);
  return match === null
    ? null
    : {
        mention: match[1]!.toLowerCase() as TeamAgentMention,
        request: text.slice(match[0].length).trim(),
      };
};

export const typedChannelName = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s_./]+/gu, "-")
    .replace(/[^\p{Ll}\p{N}-]/gu, "")
    .replace(/^-+/u, "")
    .slice(0, TEAM_CHANNEL_NAME_MAX);

export const channelNameFrom = (text: string) => typedChannelName(text).replace(/-+$/u, "");

const teamRepository = (identity: RepositoryIdentity, title: string): TeamRepository => ({
  key: repositoryGroupingKeyOf(identity),
  name:
    (identity.origin
      ? repositoryGroupingDisplayNameOf(identity)
      : identity.owner && identity.name
        ? `${identity.owner}/${identity.name}`
        : identity.displayName) ?? title,
  remoteUrl: withoutRemoteUrlCredentials(identity.origin?.remoteUrl ?? identity.locator.remoteUrl),
  webUrl: identity.webUrl ?? null,
});

export const availableRepositories = (
  projects: ReadonlyArray<{
    readonly title: string;
    readonly repositoryIdentity?: RepositoryIdentity | null | undefined;
  }>,
  channels: ReadonlyArray<TeamChannel>,
): ReadonlyArray<TeamRepository> => {
  const taken = new Set(channels.map((channel) => channel.repository?.key));
  const byKey = new Map<string, TeamRepository>();
  for (const { title, repositoryIdentity } of projects) {
    if (!repositoryIdentity) continue;
    const repository = teamRepository(repositoryIdentity, title);
    if (!taken.has(repository.key)) byKey.set(repository.key, repository);
  }
  return [...byKey.values()].toSorted((a, b) => a.name.localeCompare(b.name));
};

export const repositoryShortName = (repository: TeamRepository) =>
  repository.name.split("/").at(-1) ?? repository.name;
