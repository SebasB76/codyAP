import {
  EMPTY_TEAM_SPACE_STATE,
  type TeamChannel,
  type TeamChannelId,
  type TeamCustomer,
  type TeamCustomerId,
  type TeamEntry,
  type TeamEntryId,
  type TeamFile,
  type TeamFileContent,
  type TeamFileId,
  type TeamRoutine,
  type TeamRoutineId,
  type TeamSpaceAnswerInput,
  type TeamSpaceCreateChannelInput,
  type TeamSpaceDecideInput,
  TeamSpaceError,
  type TeamSpaceEvent,
  type TeamSpacePostInput,
  type TeamSpaceReplyInput,
  type TeamSpaceSaveCustomerInput,
  type TeamSpaceSaveRoutineInput,
  type TeamSpaceSaveSpecialistInput,
  type TeamSpaceSearchInput,
  type TeamSpaceState,
  type TeamSpaceUpdateInput,
  type TeamSpaceUploadInput,
  type TeamSpecialist,
  type TeamSpecialistId,
  applyTeamSpaceEvent,
} from "@t3tools/contracts/teamSpace";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { type RepositoryIdentity, repositoryGroupingKeyOf } from "@t3tools/contracts/environment";
import * as Context from "effect/Context";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as RpcClient from "effect/rpc/RpcClient";
import type * as RpcClientError from "effect/rpc/RpcClientError";
import * as RpcSerialization from "effect/rpc/RpcSerialization";

import * as RepositoryIdentityResolver from "../project/RepositoryIdentityResolver.ts";
import {
  TEAM_SPACE_PATH,
  type TeamSpaceApprovalInput,
  type TeamSpaceClaimRoutineInput,
  type TeamSpaceFailRoutineInput,
  type TeamFavorEvent,
  type TeamFavorId,
  type TeamFavorOutcome,
  type TeamHandover,
  TeamSpaceCredentials,
  TeamSpaceRpcs,
  type TeamSpaceWorkInput,
} from "./protocol.ts";
import { type TeamBriefing, renderTeamBriefing, type TeamThreadPlace } from "./teamBriefing.ts";
import { teamSpaceFile } from "./teamSpaceFile.ts";

const RECONNECT_EVERY = "2 seconds";
const SILENCE_MEANS_DISCONNECTED = "150 seconds";
const ANSWER_WITHIN = "20 seconds";
const FAVOR_WITHIN = "150 seconds";

const decodeCredentials = Schema.decodeEffect(Schema.fromJsonString(TeamSpaceCredentials));

const readCredentials = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const file = yield* teamSpaceFile;
  if (!(yield* fs.exists(file))) return undefined;
  return yield* fs.readFileString(file).pipe(Effect.flatMap(decodeCredentials));
}).pipe(
  Effect.catchCause((cause) =>
    Effect.logWarning("the team space credentials are unreadable", { cause }).pipe(
      Effect.as(undefined),
    ),
  ),
);

export class TeamSpace extends Context.Service<
  TeamSpace,
  {
    readonly joined: boolean;
    readonly state: Effect.Effect<TeamSpaceState>;
    readonly events: Stream.Stream<TeamSpaceEvent>;
    readonly channelOf: (cwd: string) => Effect.Effect<TeamChannel | undefined>;
    readonly placeThread: (threadId: ThreadId, place: TeamThreadPlace) => Effect.Effect<void>;
    readonly briefing: (cwd: string, threadId: ThreadId) => Effect.Effect<TeamBriefing | undefined>;
    readonly createChannel: (
      input: TeamSpaceCreateChannelInput,
    ) => Effect.Effect<TeamChannel, TeamSpaceError>;
    readonly post: (
      input: TeamSpacePostInput & { readonly agent: string | null },
    ) => Effect.Effect<TeamEntry, TeamSpaceError>;
    readonly update: (input: TeamSpaceUpdateInput) => Effect.Effect<TeamEntry, TeamSpaceError>;
    readonly remove: (id: TeamEntryId) => Effect.Effect<void, TeamSpaceError>;
    readonly reportWork: (input: TeamSpaceWorkInput) => Effect.Effect<TeamEntry, TeamSpaceError>;
    readonly reply: (input: TeamSpaceReplyInput) => Effect.Effect<TeamEntry, TeamSpaceError>;
    readonly requestApproval: (
      input: TeamSpaceApprovalInput,
    ) => Effect.Effect<TeamEntry, TeamSpaceError>;
    readonly decide: (input: TeamSpaceDecideInput) => Effect.Effect<TeamEntry, TeamSpaceError>;
    readonly markSent: (id: TeamEntryId) => Effect.Effect<TeamEntry, TeamSpaceError>;
    readonly settleDeliveries: (
      ids: ReadonlyArray<TeamEntryId>,
    ) => Effect.Effect<void, TeamSpaceError>;
    readonly saveSpecialist: (
      input: TeamSpaceSaveSpecialistInput,
    ) => Effect.Effect<TeamSpecialist, TeamSpaceError>;
    readonly removeSpecialist: (id: TeamSpecialistId) => Effect.Effect<void, TeamSpaceError>;
    readonly saveRoutine: (
      input: TeamSpaceSaveRoutineInput,
    ) => Effect.Effect<TeamRoutine, TeamSpaceError>;
    readonly removeRoutine: (id: TeamRoutineId) => Effect.Effect<void, TeamSpaceError>;
    readonly claimRoutine: (
      input: TeamSpaceClaimRoutineInput,
    ) => Effect.Effect<boolean, TeamSpaceError>;
    readonly failRoutine: (input: TeamSpaceFailRoutineInput) => Effect.Effect<void, TeamSpaceError>;
    readonly saveCustomer: (
      input: TeamSpaceSaveCustomerInput & { readonly agent: string | null },
    ) => Effect.Effect<TeamCustomer, TeamSpaceError>;
    readonly removeCustomer: (id: TeamCustomerId) => Effect.Effect<void, TeamSpaceError>;
    readonly upload: (input: TeamSpaceUploadInput) => Effect.Effect<TeamFile, TeamSpaceError>;
    readonly download: (id: TeamFileId) => Effect.Effect<TeamFileContent, TeamSpaceError>;
    readonly answer: (input: TeamSpaceAnswerInput) => Effect.Effect<TeamEntry, TeamSpaceError>;
    readonly takeOver: (id: TeamEntryId) => Effect.Effect<TeamHandover, TeamSpaceError>;
    readonly favors: Stream.Stream<TeamFavorEvent>;
    readonly settleFavor: (
      id: TeamFavorId,
      outcome: TeamFavorOutcome,
    ) => Effect.Effect<void, TeamSpaceError>;
    readonly search: (
      input: TeamSpaceSearchInput,
    ) => Effect.Effect<ReadonlyArray<TeamEntry>, TeamSpaceError>;
  }
>()("t3/teamSpace/TeamSpace") {}

const offline = (cause?: unknown) =>
  new TeamSpaceError({
    reason: "offline",
    message: "The team space does not answer right now. Try again in a moment.",
    ...(cause === undefined ? {} : { cause }),
  });

const notJoined = Effect.fail(
  new TeamSpaceError({ reason: "offline", message: "This server is not part of a team space." }),
);

const withoutTeam = TeamSpace.of({
  joined: false,
  state: Effect.succeed(EMPTY_TEAM_SPACE_STATE),
  events: Stream.concat(Stream.succeed({ type: "offline" }), Stream.never),
  channelOf: Effect.fn("TeamSpace.channelOf")(() => Effect.undefined),
  placeThread: Effect.fn("TeamSpace.placeThread")(() => Effect.void),
  briefing: Effect.fn("TeamSpace.briefing")(() => Effect.undefined),
  createChannel: Effect.fn("TeamSpace.createChannel")(() => notJoined),
  post: Effect.fn("TeamSpace.post")(() => notJoined),
  update: Effect.fn("TeamSpace.update")(() => notJoined),
  remove: Effect.fn("TeamSpace.remove")(() => notJoined),
  reportWork: Effect.fn("TeamSpace.reportWork")(() => notJoined),
  reply: Effect.fn("TeamSpace.reply")(() => notJoined),
  requestApproval: Effect.fn("TeamSpace.requestApproval")(() => notJoined),
  decide: Effect.fn("TeamSpace.decide")(() => notJoined),
  markSent: Effect.fn("TeamSpace.markSent")(() => notJoined),
  settleDeliveries: Effect.fn("TeamSpace.settleDeliveries")(() => notJoined),
  saveSpecialist: Effect.fn("TeamSpace.saveSpecialist")(() => notJoined),
  removeSpecialist: Effect.fn("TeamSpace.removeSpecialist")(() => notJoined),
  saveRoutine: Effect.fn("TeamSpace.saveRoutine")(() => notJoined),
  removeRoutine: Effect.fn("TeamSpace.removeRoutine")(() => notJoined),
  claimRoutine: Effect.fn("TeamSpace.claimRoutine")(() => notJoined),
  failRoutine: Effect.fn("TeamSpace.failRoutine")(() => notJoined),
  saveCustomer: Effect.fn("TeamSpace.saveCustomer")(() => notJoined),
  removeCustomer: Effect.fn("TeamSpace.removeCustomer")(() => notJoined),
  upload: Effect.fn("TeamSpace.upload")(() => notJoined),
  download: Effect.fn("TeamSpace.download")(() => notJoined),
  answer: Effect.fn("TeamSpace.answer")(() => notJoined),
  takeOver: Effect.fn("TeamSpace.takeOver")(() => notJoined),
  favors: Stream.empty,
  settleFavor: Effect.fn("TeamSpace.settleFavor")(() => notJoined),
  search: Effect.fn("TeamSpace.search")(() => notJoined),
});

export const channelFollowing = (
  state: TeamSpaceState,
  identity: RepositoryIdentity | null | undefined,
) =>
  identity == null
    ? undefined
    : state.space?.channels.find(
        (channel) => channel.repository?.key === repositoryGroupingKeyOf(identity),
      );

const connect = Effect.fn("TeamSpace.connect")(function* (credentials: TeamSpaceCredentials) {
  const repositories = yield* RepositoryIdentityResolver.RepositoryIdentityResolver;
  const http = yield* HttpClient.HttpClient;
  const protocol = yield* RpcClient.makeProtocolHttp(
    http.pipe(
      HttpClient.mapRequest((request) =>
        request.pipe(
          HttpClientRequest.prependUrl(`${credentials.url.replace(/\/+$/, "")}${TEAM_SPACE_PATH}`),
          HttpClientRequest.bearerToken(credentials.token),
        ),
      ),
    ),
  ).pipe(Effect.provide(RpcSerialization.layerNdjson));
  const client = yield* RpcClient.make(TeamSpaceRpcs, { disableTracing: true }).pipe(
    Effect.provideService(RpcClient.Protocol, protocol),
  );

  const current = yield* Ref.make(EMPTY_TEAM_SPACE_STATE);
  const changes = yield* PubSub.unbounded<TeamSpaceEvent>();
  const placed = yield* Ref.make<ReadonlyMap<ThreadId, TeamThreadPlace>>(new Map());
  const favors = yield* Queue.unbounded<TeamFavorEvent>();
  const turn = yield* Semaphore.make(1);

  const accept = (event: TeamSpaceEvent) =>
    turn.withPermit(
      Ref.update(current, (state) => applyTeamSpaceEvent(state, event)).pipe(
        Effect.andThen(PubSub.publish(changes, event)),
      ),
    );

  yield* client.subscribe({}).pipe(
    Stream.timeout(SILENCE_MEANS_DISCONNECTED),
    Stream.runForEach((event) =>
      event.type === "favor" ? Queue.offer(favors, event) : accept(event),
    ),
    Effect.catchCause((cause) => Effect.logDebug("the team space connection ended", { cause })),
    Effect.andThen(accept({ type: "offline" })),
    Effect.repeat(Schedule.spaced(RECONNECT_EVERY)),
    Effect.forkScoped,
  );

  const events: Stream.Stream<TeamSpaceEvent> = Stream.unwrap(
    turn.withPermit(
      Effect.gen(function* () {
        const subscription = yield* PubSub.subscribe(changes);
        const { connected, space } = yield* Ref.get(current);
        const known: Array<TeamSpaceEvent> = [
          ...(space === null ? [] : [{ type: "snapshot" as const, snapshot: space }]),
          ...(connected ? [] : [{ type: "offline" as const }]),
        ];
        return Stream.concat(Stream.fromIterable(known), Stream.fromSubscription(subscription));
      }),
    ),
  );

  const channelOf = Effect.fn("TeamSpace.channelOf")(function* (cwd: string) {
    const state = yield* Ref.get(current);
    if (state.space === null) return undefined;
    const identity = yield* repositories.resolve(cwd).pipe(Effect.orElseSucceed(() => null));
    return channelFollowing(state, identity);
  });

  const call = <A>(
    effect: Effect.Effect<A, TeamSpaceError | RpcClientError.RpcClientError>,
    within: Duration.Input = ANSWER_WITHIN,
  ) =>
    effect.pipe(
      Effect.timeout(within),
      Effect.catchTags({
        RpcClientError: (cause) => Effect.fail(offline(cause)),
        TimeoutError: (cause) => Effect.fail(offline(cause)),
      }),
    );

  return TeamSpace.of({
    joined: true,
    state: Ref.get(current),
    events,
    channelOf,
    placeThread: Effect.fn("TeamSpace.placeThread")((threadId, place) =>
      Ref.update(placed, (known) => new Map(known).set(threadId, place)),
    ),
    briefing: Effect.fn("TeamSpace.briefing")(function* (cwd, threadId) {
      const { space } = yield* Ref.get(current);
      const place: TeamThreadPlace | undefined =
        (yield* Ref.get(placed)).get(threadId) ??
        space?.entries.find((entry) => entry.thread?.threadId === threadId);
      const channel =
        space?.channels.find(({ id }) => id === place?.channelId) ?? (yield* channelOf(cwd));
      return space === null || channel === undefined
        ? undefined
        : renderTeamBriefing(space, channel, place);
    }),
    createChannel: Effect.fn("TeamSpace.createChannel")((input) =>
      call(client.createChannel(input)),
    ),
    post: Effect.fn("TeamSpace.post")((input) => call(client.post(input))),
    update: Effect.fn("TeamSpace.update")((input) => call(client.update(input))),
    remove: Effect.fn("TeamSpace.remove")((id) => call(client.remove({ id }))),
    reportWork: Effect.fn("TeamSpace.reportWork")((input) => call(client.reportWork(input))),
    reply: Effect.fn("TeamSpace.reply")((input) => call(client.reply(input))),
    requestApproval: Effect.fn("TeamSpace.requestApproval")((input) =>
      call(client.requestApproval(input)),
    ),
    decide: Effect.fn("TeamSpace.decide")((input) => call(client.decide(input))),
    markSent: Effect.fn("TeamSpace.markSent")((id) => call(client.markSent({ id }))),
    settleDeliveries: Effect.fn("TeamSpace.settleDeliveries")((ids) =>
      call(client.settleDeliveries({ ids })),
    ),
    saveSpecialist: Effect.fn("TeamSpace.saveSpecialist")((input) =>
      call(client.saveSpecialist(input)),
    ),
    removeSpecialist: Effect.fn("TeamSpace.removeSpecialist")((id) =>
      call(client.removeSpecialist({ id })),
    ),
    saveRoutine: Effect.fn("TeamSpace.saveRoutine")((input) => call(client.saveRoutine(input))),
    removeRoutine: Effect.fn("TeamSpace.removeRoutine")((id) => call(client.removeRoutine({ id }))),
    claimRoutine: Effect.fn("TeamSpace.claimRoutine")((input) => call(client.claimRoutine(input))),
    failRoutine: Effect.fn("TeamSpace.failRoutine")((input) => call(client.failRoutine(input))),
    saveCustomer: Effect.fn("TeamSpace.saveCustomer")((input) => call(client.saveCustomer(input))),
    removeCustomer: Effect.fn("TeamSpace.removeCustomer")((id) =>
      call(client.removeCustomer({ id })),
    ),
    upload: Effect.fn("TeamSpace.upload")((input) => call(client.upload(input), FAVOR_WITHIN)),
    download: Effect.fn("TeamSpace.download")((id) => call(client.download({ id }), FAVOR_WITHIN)),
    answer: Effect.fn("TeamSpace.answer")((input) => call(client.answer(input), FAVOR_WITHIN)),
    takeOver: Effect.fn("TeamSpace.takeOver")((id) => call(client.takeOver({ id }), FAVOR_WITHIN)),
    favors: Stream.fromQueue(favors),
    settleFavor: Effect.fn("TeamSpace.settleFavor")((id, outcome) =>
      call(client.settleFavor({ id, outcome }), FAVOR_WITHIN),
    ),
    search: Effect.fn("TeamSpace.search")((input) =>
      call(client.search(input)).pipe(Effect.map(({ entries }) => entries)),
    ),
  });
});

export const layer = Layer.effect(
  TeamSpace,
  Effect.flatMap(readCredentials, (credentials) =>
    credentials === undefined ? Effect.succeed(withoutTeam) : connect(credentials),
  ),
);
