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
export const TEAM_SPECIALIST_NAME_MAX = 40;
export const TEAM_FILE_BYTES_MAX = 8 * 1024 * 1024;
export const TEAM_ENTRY_FILES_MAX = 6;

export const TeamChannelId = TrimmedNonEmptyString.pipe(Schema.brand("TeamChannelId"));
export type TeamChannelId = typeof TeamChannelId.Type;
export const TeamEntryId = TrimmedNonEmptyString.pipe(Schema.brand("TeamEntryId"));
export type TeamEntryId = typeof TeamEntryId.Type;

export const TeamSpecialistId = TrimmedNonEmptyString.pipe(Schema.brand("TeamSpecialistId"));
export type TeamSpecialistId = typeof TeamSpecialistId.Type;
export const TeamRoutineId = TrimmedNonEmptyString.pipe(Schema.brand("TeamRoutineId"));
export type TeamRoutineId = typeof TeamRoutineId.Type;
export const TeamCustomerId = TrimmedNonEmptyString.pipe(Schema.brand("TeamCustomerId"));
export type TeamCustomerId = typeof TeamCustomerId.Type;
export const TeamFileId = TrimmedNonEmptyString.pipe(Schema.brand("TeamFileId"));
export type TeamFileId = typeof TeamFileId.Type;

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

export const TeamSpecialistRole = Schema.Literals([
  "lead",
  "sales",
  "marketing",
  "engineering",
  "research",
  "support",
  "finance",
  "custom",
]);
export type TeamSpecialistRole = typeof TeamSpecialistRole.Type;

export const TeamSpecialist = Schema.Struct({
  id: TeamSpecialistId,
  role: TeamSpecialistRole,
  handle: TeamChannelName,
  name: Schema.NullOr(TrimmedNonEmptyString),
  instructions: Schema.String,
  model: Schema.NullOr(ModelSelection),
  active: Schema.Boolean,
});
export type TeamSpecialist = typeof TeamSpecialist.Type;

export const TeamRoutineSchedule = Schema.Struct({
  timeOfDay: Schema.String.check(Schema.isPattern(/^([01]\d|2[0-3]):[0-5]\d$/)),
  weekdays: Schema.Array(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 6 }))),
});
export type TeamRoutineSchedule = typeof TeamRoutineSchedule.Type;

export const TeamRoutine = Schema.Struct({
  id: TeamRoutineId,
  specialistId: TeamSpecialistId,
  channelId: TeamChannelId,
  owner: TrimmedNonEmptyString,
  request: TrimmedNonEmptyString,
  schedule: TeamRoutineSchedule,
  changedAt: IsoDateTime,
  lastRunAt: Schema.NullOr(IsoDateTime),
  failure: Schema.NullOr(Schema.String),
});
export type TeamRoutine = typeof TeamRoutine.Type;

export const TeamFile = Schema.Struct({
  id: TeamFileId,
  name: TrimmedNonEmptyString,
  mimeType: TrimmedNonEmptyString,
  size: Schema.Int,
});
export type TeamFile = typeof TeamFile.Type;

export const TeamNoteKind = Schema.Literals(["message", "decision", "task", "goal", "memory"]);
export type TeamNoteKind = typeof TeamNoteKind.Type;
export const TeamEntryKind = Schema.Literals([
  "message",
  "decision",
  "task",
  "goal",
  "memory",
  "approval",
  "work",
]);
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

export const TeamCustomerStage = Schema.Literals([
  "lead",
  "contacted",
  "interested",
  "won",
  "lost",
]);
export type TeamCustomerStage = typeof TeamCustomerStage.Type;

const CustomerText = TrimmedNonEmptyString.check(Schema.isMaxLength(500));
const DayText = Schema.String.check(
  Schema.isPattern(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/),
);

export const TeamCustomerDetails = Schema.Struct({
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(120)),
  stage: TeamCustomerStage,
  phone: Schema.NullOr(TrimmedNonEmptyString.check(Schema.isMaxLength(40))),
  place: Schema.NullOr(CustomerText),
  objection: Schema.NullOr(CustomerText),
  nextStep: Schema.NullOr(CustomerText),
  nextStepOn: Schema.NullOr(DayText),
  nextStepBy: Schema.NullOr(TrimmedNonEmptyString.check(Schema.isMaxLength(60))),
  source: Schema.NullOr(CustomerText),
  notes: Schema.String.check(Schema.isMaxLength(TEAM_ENTRY_TEXT_MAX)),
});
export type TeamCustomerDetails = typeof TeamCustomerDetails.Type;

export const TeamCustomer = Schema.Struct({
  ...TeamCustomerDetails.fields,
  id: TeamCustomerId,
  channelId: TeamChannelId,
  updatedBy: TeamAuthor,
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type TeamCustomer = typeof TeamCustomer.Type;

export const TeamApprovalAction = Schema.Literals([
  "message",
  "publish",
  "release",
  "money",
  "other",
]);
export type TeamApprovalAction = typeof TeamApprovalAction.Type;

export const TeamVerdictOutcome = Schema.Literals(["approved", "changes", "rejected", "replaced"]);
export type TeamVerdictOutcome = typeof TeamVerdictOutcome.Type;

export const TeamApproval = Schema.Struct({
  action: TeamApprovalAction,
  recipient: Schema.NullOr(TrimmedNonEmptyString),
  phone: Schema.NullOr(TrimmedNonEmptyString),
  customerId: Schema.NullOr(TeamCustomerId),
  verdict: Schema.NullOr(
    Schema.Struct({
      outcome: TeamVerdictOutcome,
      member: TrimmedNonEmptyString,
      comment: Schema.NullOr(TrimmedNonEmptyString),
      at: IsoDateTime,
    }),
  ),
  sentBy: Schema.NullOr(TrimmedNonEmptyString),
});
export type TeamApproval = typeof TeamApproval.Type;

export const TeamDelivery = Schema.Literals(["pending", "delivered"]);
export type TeamDelivery = typeof TeamDelivery.Type;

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
  specialistId: Schema.NullOr(TeamSpecialistId),
  assignedBy: Schema.NullOr(TeamEntryId),
  approval: Schema.NullOr(TeamApproval),
  files: Schema.Array(TeamFile),
  delivery: Schema.NullOr(TeamDelivery),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type TeamEntry = typeof TeamEntry.Type;

export const TeamSpaceSnapshot = Schema.Struct({
  me: TrimmedNonEmptyString,
  members: Schema.Array(TeamMember),
  channels: Schema.Array(TeamChannel),
  entries: Schema.Array(TeamEntry),
  specialists: Schema.Array(TeamSpecialist),
  routines: Schema.Array(TeamRoutine),
  customers: Schema.Array(TeamCustomer),
});
export type TeamSpaceSnapshot = typeof TeamSpaceSnapshot.Type;

export const TeamSpaceEvent = Schema.Union([
  Schema.Struct({ type: Schema.Literal("snapshot"), snapshot: TeamSpaceSnapshot }),
  Schema.Struct({ type: Schema.Literal("members"), members: Schema.Array(TeamMember) }),
  Schema.Struct({ type: Schema.Literal("channel"), channel: TeamChannel }),
  Schema.Struct({ type: Schema.Literal("entry"), entry: TeamEntry }),
  Schema.Struct({ type: Schema.Literal("entry-removed"), id: TeamEntryId }),
  Schema.Struct({ type: Schema.Literal("specialist"), specialist: TeamSpecialist }),
  Schema.Struct({ type: Schema.Literal("specialist-removed"), id: TeamSpecialistId }),
  Schema.Struct({ type: Schema.Literal("routine"), routine: TeamRoutine }),
  Schema.Struct({ type: Schema.Literal("routine-removed"), id: TeamRoutineId }),
  Schema.Struct({ type: Schema.Literal("customer"), customer: TeamCustomer }),
  Schema.Struct({ type: Schema.Literal("customer-removed"), id: TeamCustomerId }),
  Schema.Struct({ type: Schema.Literal("offline") }),
]);
export type TeamSpaceEvent = typeof TeamSpaceEvent.Type;

const EntryText = TrimmedNonEmptyString.check(Schema.isMaxLength(TEAM_ENTRY_TEXT_MAX));
const EntryFiles = Schema.Array(TeamFileId).check(Schema.isMaxLength(TEAM_ENTRY_FILES_MAX));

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
  files: Schema.optionalKey(EntryFiles),
  specialistId: Schema.optionalKey(TeamSpecialistId),
  partOf: Schema.optionalKey(TeamEntryId),
});
export type TeamSpacePostInput = typeof TeamSpacePostInput.Type;

export const TeamSpaceReplyInput = Schema.Struct({
  id: TeamEntryId,
  text: EntryText,
  files: Schema.optionalKey(EntryFiles),
});
export type TeamSpaceReplyInput = typeof TeamSpaceReplyInput.Type;

export const TeamSpaceDecideInput = Schema.Struct({
  id: TeamEntryId,
  outcome: Schema.Literals(["approved", "changes", "rejected"]),
  comment: Schema.optionalKey(EntryText),
});
export type TeamSpaceDecideInput = typeof TeamSpaceDecideInput.Type;

export const TeamSpaceMarkSentInput = Schema.Struct({ id: TeamEntryId });
export type TeamSpaceMarkSentInput = typeof TeamSpaceMarkSentInput.Type;

export const TeamSpaceSaveSpecialistInput = Schema.Struct({
  id: Schema.NullOr(TeamSpecialistId),
  handle: TeamChannelName,
  name: Schema.NullOr(TrimmedNonEmptyString.check(Schema.isMaxLength(TEAM_SPECIALIST_NAME_MAX))),
  instructions: Schema.String.check(Schema.isMaxLength(TEAM_ENTRY_TEXT_MAX)),
  model: Schema.NullOr(ModelSelection),
  active: Schema.Boolean,
});
export type TeamSpaceSaveSpecialistInput = typeof TeamSpaceSaveSpecialistInput.Type;

export const TeamSpaceRemoveSpecialistInput = Schema.Struct({ id: TeamSpecialistId });
export type TeamSpaceRemoveSpecialistInput = typeof TeamSpaceRemoveSpecialistInput.Type;

export const TeamSpaceSaveRoutineInput = Schema.Struct({
  id: Schema.NullOr(TeamRoutineId),
  specialistId: TeamSpecialistId,
  channelId: TeamChannelId,
  request: EntryText,
  schedule: TeamRoutineSchedule,
});
export type TeamSpaceSaveRoutineInput = typeof TeamSpaceSaveRoutineInput.Type;

export const TeamSpaceRemoveRoutineInput = Schema.Struct({ id: TeamRoutineId });
export type TeamSpaceRemoveRoutineInput = typeof TeamSpaceRemoveRoutineInput.Type;

export const TeamSpaceSaveCustomerInput = Schema.Struct({
  id: Schema.NullOr(TeamCustomerId),
  channelId: TeamChannelId,
  details: TeamCustomerDetails,
});
export type TeamSpaceSaveCustomerInput = typeof TeamSpaceSaveCustomerInput.Type;

export const TeamSpaceRemoveCustomerInput = Schema.Struct({ id: TeamCustomerId });
export type TeamSpaceRemoveCustomerInput = typeof TeamSpaceRemoveCustomerInput.Type;

export const TeamSpaceUploadInput = Schema.Struct({
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(200)),
  mimeType: TrimmedNonEmptyString.check(Schema.isMaxLength(200)),
  content: Schema.Uint8ArrayFromBase64,
});
export type TeamSpaceUploadInput = typeof TeamSpaceUploadInput.Type;

export const TeamSpaceDownloadInput = Schema.Struct({ id: TeamFileId });
export type TeamSpaceDownloadInput = typeof TeamSpaceDownloadInput.Type;

export const TeamFileContent = Schema.Struct({
  file: TeamFile,
  content: Schema.Uint8ArrayFromBase64,
});
export type TeamFileContent = typeof TeamFileContent.Type;

export const TeamSpaceBringInput = Schema.Struct({
  threadId: ThreadId,
  member: TrimmedNonEmptyString,
});
export type TeamSpaceBringInput = typeof TeamSpaceBringInput.Type;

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
  specialistId: Schema.optionalKey(TeamSpecialistId),
  files: Schema.optionalKey(EntryFiles),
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
    "too_large",
    "too_many",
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

const withoutId = <T extends { readonly id: string }>(items: ReadonlyArray<T>, id: string) =>
  items.filter((item) => item.id !== id);

const applyToSpace = (space: TeamSpaceSnapshot, event: TeamSpaceEvent): TeamSpaceSnapshot => {
  switch (event.type) {
    case "members":
      return { ...space, members: event.members };
    case "channel":
      return { ...space, channels: replaceById(space.channels, event.channel) };
    case "entry":
      return { ...space, entries: replaceById(space.entries, event.entry) };
    case "entry-removed":
      return { ...space, entries: withoutId(space.entries, event.id) };
    case "specialist":
      return { ...space, specialists: replaceById(space.specialists, event.specialist) };
    case "specialist-removed":
      return { ...space, specialists: withoutId(space.specialists, event.id) };
    case "routine":
      return { ...space, routines: replaceById(space.routines, event.routine) };
    case "routine-removed":
      return { ...space, routines: withoutId(space.routines, event.id) };
    case "customer":
      return { ...space, customers: replaceById(space.customers, event.customer) };
    case "customer-removed":
      return { ...space, customers: withoutId(space.customers, event.id) };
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
