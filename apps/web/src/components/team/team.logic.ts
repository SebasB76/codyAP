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
  type TeamEntry,
  type TeamEntryId,
  type TeamNoteKind,
  type TeamPullRequest,
  type TeamRepository,
  type TeamSpaceSnapshot,
} from "@t3tools/contracts/teamSpace";
import { withoutRemoteUrlCredentials } from "@t3tools/shared/cloneUrl";

const GROUP_WINDOW_MS = 5 * 60_000;
const LONG_ANSWER_LINES = 10;
const LONG_ANSWER_LENGTH = 700;

export type TeamComposerMode = TeamNoteKind | "ask";
export type TeamSeenEntries = Readonly<Record<string, string>>;

export interface TeamTimelineRow {
  readonly entry: TeamEntry;
  readonly work: ReadonlyArray<TeamEntry>;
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
  previous.work.length === 0 &&
  sameAuthor(previous.entry.author, entry.author) &&
  Date.parse(entry.createdAt) - Date.parse(previous.entry.createdAt) < GROUP_WINDOW_MS;

export const buildTimeline = (
  entries: ReadonlyArray<TeamEntry>,
): ReadonlyArray<TeamTimelineDay> => {
  const ids = new Set(entries.map((entry) => entry.id));
  const answers = new Map<TeamEntryId, TeamEntry[]>();
  const roots: TeamEntry[] = [];
  const rootOf = new Map<TeamEntryId, TeamEntryId>();
  for (const entry of entries) {
    if (entry.kind === "work" && entry.replyTo !== null && ids.has(entry.replyTo)) {
      const root = rootOf.get(entry.replyTo) ?? entry.replyTo;
      rootOf.set(entry.id, root);
      const known = answers.get(root);
      if (known) known.push(entry);
      else answers.set(root, [entry]);
    } else roots.push(entry);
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
      work: answers.get(entry.id) ?? [],
      startsGroup: !continues(day.rows.at(-1), entry),
    });
  }
  return days;
};

export const recentDays = (
  days: ReadonlyArray<TeamTimelineDay>,
  limit: number,
  focusId: string | undefined,
): { readonly days: ReadonlyArray<TeamTimelineDay>; readonly hidden: number } => {
  const rows = days.flatMap((day) => day.rows);
  const focusAt = rows.findIndex(
    (row) => row.entry.id === focusId || row.work.some((entry) => entry.id === focusId),
  );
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

export interface TeamNow {
  readonly waiting: ReadonlyArray<TeamEntry>;
  readonly stuck: ReadonlyArray<TeamEntry>;
  readonly working: ReadonlyArray<TeamEntry>;
  readonly pullRequests: TeamKnowledge["pullRequests"];
}

export const teamNow = ({ entries, me }: TeamSpaceSnapshot): TeamNow => {
  const { working, pullRequests } = teamKnowledge(entries);
  const unattended = (...statuses: ReadonlyArray<TeamEntry["status"]>) =>
    entries
      .filter(
        (entry) => statuses.includes(entry.status) && continuationOf(entries, entry) === undefined,
      )
      .toSorted((a, b) => Number(b.author.member === me) - Number(a.author.member === me));
  return {
    waiting: unattended("waiting"),
    stuck: unattended("failed", "interrupted"),
    working: working.filter((entry) => entry.status === "working"),
    pullRequests,
  };
};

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
