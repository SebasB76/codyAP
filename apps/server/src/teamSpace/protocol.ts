import {
  TeamChannel,
  TeamChannelId,
  TeamEntry,
  TeamEntryId,
  TeamPullRequest,
  TeamRequest,
  TeamSpaceAnswerInput,
  TeamSpaceCreateChannelInput,
  TeamSpaceError,
  TeamSpaceEvent,
  TeamSpacePostInput,
  TeamSpaceRemoveInput,
  TeamSpaceSearchInput,
  TeamSpaceSearchResult,
  TeamSpaceSubscribeInput,
  TeamSpaceTakeOverInput,
  TeamSpaceUpdateInput,
  TeamThreadRef,
  TeamWorkStatus,
} from "@t3tools/contracts/teamSpace";
import {
  GitRefName,
  RuntimeRequestId,
  TrimmedNonEmptyString,
} from "@t3tools/contracts/baseSchemas";
import { OrchestratorMcpImportedMessage } from "@t3tools/contracts/orchestratorMcp";
import { ProviderUserInputAnswers } from "@t3tools/contracts/providerPolicy";
import * as Context from "effect/Context";
import * as Schema from "effect/Schema";
import * as Rpc from "effect/rpc/Rpc";
import * as RpcGroup from "effect/rpc/RpcGroup";
import * as RpcMiddleware from "effect/rpc/RpcMiddleware";

export const TEAM_SPACE_PATH = "/team-space";

export class CurrentMember extends Context.Service<CurrentMember, { readonly name: string }>()(
  "t3/teamSpace/protocol/CurrentMember",
) {}

export class MemberAuth extends RpcMiddleware.Service<MemberAuth, { provides: CurrentMember }>()(
  "t3/teamSpace/protocol/MemberAuth",
  { error: TeamSpaceError },
) {}

const Agent = Schema.NullOr(TrimmedNonEmptyString);

export const TeamSpaceWorkInput = Schema.Struct({
  channelId: TeamChannelId,
  agent: TrimmedNonEmptyString,
  thread: TeamThreadRef,
  title: Schema.String,
  text: Schema.String,
  status: TeamWorkStatus,
  replyTo: Schema.NullOr(TeamEntryId),
  pullRequests: Schema.Array(TeamPullRequest),
  request: Schema.NullOr(TeamRequest),
});
export type TeamSpaceWorkInput = typeof TeamSpaceWorkInput.Type;

export const TeamFavorId = TrimmedNonEmptyString.pipe(Schema.brand("TeamFavorId"));
export type TeamFavorId = typeof TeamFavorId.Type;

export const TeamFavor = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("answer"),
    requestId: RuntimeRequestId,
    answers: ProviderUserInputAnswers,
  }),
  Schema.Struct({ type: Schema.Literal("hand-over") }),
]);
export type TeamFavor = typeof TeamFavor.Type;

export const TeamFavorEvent = Schema.Struct({
  type: Schema.Literal("favor"),
  id: TeamFavorId,
  thread: TeamThreadRef,
  by: TrimmedNonEmptyString,
  favor: TeamFavor,
});
export type TeamFavorEvent = typeof TeamFavorEvent.Type;

export const TeamHandover = Schema.Struct({
  handoffId: TrimmedNonEmptyString,
  title: TrimmedNonEmptyString,
  messages: Schema.Array(OrchestratorMcpImportedMessage),
  work: Schema.NullOr(
    Schema.Struct({
      bundle: Schema.Uint8ArrayFromBase64,
      branch: Schema.NullOr(GitRefName),
      tip: TrimmedNonEmptyString,
      snapshot: TrimmedNonEmptyString,
      lfs: Schema.Boolean,
    }),
  ),
});
export type TeamHandover = typeof TeamHandover.Type;

export const TeamFavorOutcome = Schema.Union([
  Schema.Struct({ type: Schema.Literal("answered") }),
  Schema.Struct({ type: Schema.Literal("handed-over"), handover: TeamHandover }),
  Schema.Struct({ type: Schema.Literal("refused"), error: TeamSpaceError }),
]);
export type TeamFavorOutcome = typeof TeamFavorOutcome.Type;

export const TeamSpaceRpcs = RpcGroup.make(
  Rpc.make("subscribe", {
    payload: TeamSpaceSubscribeInput,
    success: Schema.Union([TeamSpaceEvent, TeamFavorEvent]),
    error: TeamSpaceError,
    stream: true,
  }),
  Rpc.make("createChannel", {
    payload: TeamSpaceCreateChannelInput,
    success: TeamChannel,
    error: TeamSpaceError,
  }),
  Rpc.make("post", {
    payload: Schema.Struct({ ...TeamSpacePostInput.fields, agent: Agent }),
    success: TeamEntry,
    error: TeamSpaceError,
  }),
  Rpc.make("update", {
    payload: TeamSpaceUpdateInput,
    success: TeamEntry,
    error: TeamSpaceError,
  }),
  Rpc.make("remove", {
    payload: TeamSpaceRemoveInput,
    success: Schema.Void,
    error: TeamSpaceError,
  }),
  Rpc.make("reportWork", {
    payload: TeamSpaceWorkInput,
    success: TeamEntry,
    error: TeamSpaceError,
  }),
  Rpc.make("answer", {
    payload: TeamSpaceAnswerInput,
    success: TeamEntry,
    error: TeamSpaceError,
  }),
  Rpc.make("takeOver", {
    payload: TeamSpaceTakeOverInput,
    success: TeamHandover,
    error: TeamSpaceError,
  }),
  Rpc.make("settleFavor", {
    payload: Schema.Struct({ id: TeamFavorId, outcome: TeamFavorOutcome }),
    success: Schema.Void,
    error: TeamSpaceError,
  }),
  Rpc.make("search", {
    payload: TeamSpaceSearchInput,
    success: TeamSpaceSearchResult,
    error: TeamSpaceError,
  }),
).middleware(MemberAuth);

export const TeamSpaceCredentials = Schema.Struct({
  url: TrimmedNonEmptyString,
  token: TrimmedNonEmptyString,
});
export type TeamSpaceCredentials = typeof TeamSpaceCredentials.Type;
