import * as Schema from "effect/Schema";

import {
  EnvironmentId,
  IsoDateTime,
  RuntimeRequestId,
  ThreadId,
  TrimmedNonEmptyString,
  TrimmedString,
} from "./baseSchemas.ts";
import { ModelSelection } from "./modelSelection.ts";
import { OrchestrationV2UserInputQuestion } from "./orchestrationV2.ts";
import { ProviderUserInputAnswers } from "./providerPolicy.ts";

export const TEAM_ENTRY_TEXT_MAX = 8_000;
export const TEAM_CHANNEL_NAME_MAX = 40;

export const TeamChannelId = TrimmedNonEmptyString.pipe(Schema.brand("TeamChannelId"));
export type TeamChannelId = typeof TeamChannelId.Type;
export const TeamEntryId = TrimmedNonEmptyString.pipe(Schema.brand("TeamEntryId"));
export type TeamEntryId = typeof TeamEntryId.Type;

export const TeamChannelName = Schema.String.check(
  Schema.isPattern(/^[\p{Ll}\p{N}]([\p{Ll}\p{N}-]*[\p{Ll}\p{N}])?$/u),
  Schema.isMaxLength(TEAM_CHANNEL_NAME_MAX),
);

export const TeamRepository = Schema.Struct({
  key: TrimmedNonEmptyString,
  name: TrimmedNonEmptyString,
  remoteUrl: TrimmedNonEmptyString,
  webUrl: Schema.NullOr(TrimmedNonEmptyString),
});
export type TeamRepository = typeof TeamRepository.Type;

export const TeamChannel = Schema.Struct({
  id: TeamChannelId,
  name: TeamChannelName,
  repository: Schema.NullOr(TeamRepository),
  createdBy: TrimmedNonEmptyString,
  createdAt: IsoDateTime,
});
export type TeamChannel = typeof TeamChannel.Type;

export const TeamMember = Schema.Struct({
  name: TrimmedNonEmptyString,
  online: Schema.Boolean,
});
export type TeamMember = typeof TeamMember.Type;

export const TeamNoteKind = Schema.Literals(["message", "decision", "task"]);
export type TeamNoteKind = typeof TeamNoteKind.Type;
export const TeamEntryKind = Schema.Literals(["message", "decision", "task", "work"]);
export type TeamEntryKind = typeof TeamEntryKind.Type;

export const TeamNoteStatus = Schema.Literals(["open", "closed"]);
export type TeamNoteStatus = typeof TeamNoteStatus.Type;
export const TeamWorkStatus = Schema.Literals([
  "working",
  "waiting",
  "done",
  "failed",
  "interrupted",
  "stopped",
]);
export type TeamWorkStatus = typeof TeamWorkStatus.Type;

export const TeamAuthor = Schema.Struct({
  member: TrimmedNonEmptyString,
  agent: Schema.NullOr(TrimmedNonEmptyString),
});
export type TeamAuthor = typeof TeamAuthor.Type;

export const TeamThreadRef = Schema.Struct({ environmentId: EnvironmentId, threadId: ThreadId });
export type TeamThreadRef = typeof TeamThreadRef.Type;

export const TeamPullRequest = Schema.Struct({
  url: TrimmedNonEmptyString,
  number: Schema.Int,
  repository: TrimmedNonEmptyString,
  title: Schema.NullOr(Schema.String),
  state: Schema.NullOr(Schema.String),
});
export type TeamPullRequest = typeof TeamPullRequest.Type;

export const TeamRequest = Schema.Struct({
  id: RuntimeRequestId,
  questions: Schema.Array(OrchestrationV2UserInputQuestion),
});
export type TeamRequest = typeof TeamRequest.Type;

export const TeamAnswer = Schema.Struct({ member: TrimmedNonEmptyString, text: Schema.String });
export type TeamAnswer = typeof TeamAnswer.Type;

export const TeamEntry = Schema.Struct({
  id: TeamEntryId,
  channelId: TeamChannelId,
  kind: TeamEntryKind,
  title: Schema.NullOr(Schema.String),
  text: Schema.String,
  status: Schema.NullOr(Schema.Union([TeamNoteStatus, TeamWorkStatus])),
  author: TeamAuthor,
  thread: Schema.NullOr(TeamThreadRef),
  replyTo: Schema.NullOr(TeamEntryId),
  pullRequests: Schema.Array(TeamPullRequest),
  request: Schema.NullOr(TeamRequest),
  answer: Schema.NullOr(TeamAnswer),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type TeamEntry = typeof TeamEntry.Type;

export const TeamSpaceSnapshot = Schema.Struct({
  me: TrimmedNonEmptyString,
  members: Schema.Array(TeamMember),
  channels: Schema.Array(TeamChannel),
  entries: Schema.Array(TeamEntry),
});
export type TeamSpaceSnapshot = typeof TeamSpaceSnapshot.Type;

export const TeamSpaceEvent = Schema.Union([
  Schema.Struct({ type: Schema.Literal("snapshot"), snapshot: TeamSpaceSnapshot }),
  Schema.Struct({ type: Schema.Literal("members"), members: Schema.Array(TeamMember) }),
  Schema.Struct({ type: Schema.Literal("channel"), channel: TeamChannel }),
  Schema.Struct({ type: Schema.Literal("entry"), entry: TeamEntry }),
  Schema.Struct({ type: Schema.Literal("entry-removed"), id: TeamEntryId }),
  Schema.Struct({ type: Schema.Literal("offline") }),
]);
export type TeamSpaceEvent = typeof TeamSpaceEvent.Type;

const EntryText = TrimmedNonEmptyString.check(Schema.isMaxLength(TEAM_ENTRY_TEXT_MAX));

export const TeamSpaceSubscribeInput = Schema.Struct({});
export type TeamSpaceSubscribeInput = typeof TeamSpaceSubscribeInput.Type;

export const TeamSpaceCreateChannelInput = Schema.Struct({
  name: TeamChannelName,
  repository: Schema.NullOr(TeamRepository),
});
export type TeamSpaceCreateChannelInput = typeof TeamSpaceCreateChannelInput.Type;

export const TeamSpacePostInput = Schema.Struct({
  channelId: TeamChannelId,
  kind: TeamNoteKind,
  text: EntryText,
});
export type TeamSpacePostInput = typeof TeamSpacePostInput.Type;

export const TeamSpaceUpdateInput = Schema.Struct({
  id: TeamEntryId,
  status: Schema.optionalKey(TeamNoteStatus),
  text: Schema.optionalKey(EntryText),
});
export type TeamSpaceUpdateInput = typeof TeamSpaceUpdateInput.Type;

export const TeamSpaceRemoveInput = Schema.Struct({ id: TeamEntryId });
export type TeamSpaceRemoveInput = typeof TeamSpaceRemoveInput.Type;

export const TeamSpaceSearchInput = Schema.Struct({
  query: TrimmedString.check(Schema.isMaxLength(200)),
  channelId: Schema.optionalKey(TeamChannelId),
});
export type TeamSpaceSearchInput = typeof TeamSpaceSearchInput.Type;

export const TeamSpaceSearchResult = Schema.Struct({ entries: Schema.Array(TeamEntry) });
export type TeamSpaceSearchResult = typeof TeamSpaceSearchResult.Type;

export const TeamSpaceAskAgentInput = Schema.Struct({
  channelId: TeamChannelId,
  text: EntryText,
  modelSelection: Schema.optionalKey(ModelSelection),
});
export type TeamSpaceAskAgentInput = typeof TeamSpaceAskAgentInput.Type;

export const TeamSpaceAskAgentResult = Schema.Struct({ threadId: ThreadId });
export type TeamSpaceAskAgentResult = typeof TeamSpaceAskAgentResult.Type;

export const TeamSpaceAnswerInput = Schema.Struct({
  id: TeamEntryId,
  requestId: RuntimeRequestId,
  answers: ProviderUserInputAnswers,
});
export type TeamSpaceAnswerInput = typeof TeamSpaceAnswerInput.Type;

export const TeamSpaceTakeOverInput = Schema.Struct({ id: TeamEntryId });
export type TeamSpaceTakeOverInput = typeof TeamSpaceTakeOverInput.Type;

export class TeamSpaceError extends Schema.TaggedError<TeamSpaceError>()("TeamSpaceError", {
  reason: Schema.Literals([
    "offline",
    "unauthorized",
    "not_found",
    "name_taken",
    "repository_taken",
    "not_yours",
    "no_model",
    "launch_failed",
    "member_offline",
    "already_answered",
    "internal",
  ]),
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

export interface TeamSpaceState {
  readonly connected: boolean;
  readonly space: TeamSpaceSnapshot | null;
}

export const EMPTY_TEAM_SPACE_STATE: TeamSpaceState = { connected: false, space: null };

const replaceById = <T extends { readonly id: string }>(items: ReadonlyArray<T>, next: T) => {
  const index = items.findIndex((item) => item.id === next.id);
  return index === -1 ? [...items, next] : items.map((item, at) => (at === index ? next : item));
};

const applyToSpace = (space: TeamSpaceSnapshot, event: TeamSpaceEvent): TeamSpaceSnapshot => {
  switch (event.type) {
    case "members":
      return { ...space, members: event.members };
    case "channel":
      return { ...space, channels: replaceById(space.channels, event.channel) };
    case "entry":
      return { ...space, entries: replaceById(space.entries, event.entry) };
    case "entry-removed":
      return { ...space, entries: space.entries.filter((entry) => entry.id !== event.id) };
    default:
      return space;
  }
};

export const applyTeamSpaceEvent = (
  state: TeamSpaceState,
  event: TeamSpaceEvent,
): TeamSpaceState => {
  if (event.type === "snapshot") return { connected: true, space: event.snapshot };
  if (event.type === "offline") return { ...state, connected: false };
  return {
    connected: true,
    space: state.space === null ? null : applyToSpace(state.space, event),
  };
};
