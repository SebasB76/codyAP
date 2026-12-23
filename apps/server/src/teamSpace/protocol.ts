import {
  TeamChannel,
  TeamChannelId,
  TeamEntry,
  TeamEntryId,
  TeamPullRequest,
  TeamSpaceCreateChannelInput,
  TeamSpaceError,
  TeamSpaceEvent,
  TeamSpacePostInput,
  TeamSpaceRemoveInput,
  TeamSpaceSearchInput,
  TeamSpaceSearchResult,
  TeamSpaceSubscribeInput,
  TeamSpaceUpdateInput,
  TeamThreadRef,
  TeamWorkStatus,
} from "@t3tools/contracts/teamSpace";
import { TrimmedNonEmptyString } from "@t3tools/contracts/baseSchemas";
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
});
export type TeamSpaceWorkInput = typeof TeamSpaceWorkInput.Type;

export const TeamSpaceRpcs = RpcGroup.make(
  Rpc.make("subscribe", {
    payload: TeamSpaceSubscribeInput,
    success: TeamSpaceEvent,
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
