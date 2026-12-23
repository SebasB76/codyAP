import {
  EMPTY_TEAM_SPACE_STATE,
  type TeamChannel,
  type TeamEntry,
  type TeamEntryId,
  type TeamSpaceCreateChannelInput,
  TeamSpaceError,
  type TeamSpaceEvent,
  type TeamSpacePostInput,
  type TeamSpaceSearchInput,
  type TeamSpaceState,
  type TeamSpaceUpdateInput,
  applyTeamSpaceEvent,
} from "@t3tools/contracts/teamSpace";
import { type RepositoryIdentity, repositoryGroupingKeyOf } from "@t3tools/contracts/environment";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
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
  TeamSpaceCredentials,
  TeamSpaceRpcs,
  type TeamSpaceWorkInput,
} from "./protocol.ts";
import { type TeamBriefing, renderTeamBriefing } from "./teamBriefing.ts";
import { teamSpaceFile } from "./teamSpaceFile.ts";

const RECONNECT_EVERY = "2 seconds";
const SILENCE_MEANS_DISCONNECTED = "150 seconds";
const ANSWER_WITHIN = "20 seconds";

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
    readonly briefing: (cwd: string) => Effect.Effect<TeamBriefing | undefined>;
    readonly createChannel: (
      input: TeamSpaceCreateChannelInput,
    ) => Effect.Effect<TeamChannel, TeamSpaceError>;
    readonly post: (
      input: TeamSpacePostInput & { readonly agent: string | null },
    ) => Effect.Effect<TeamEntry, TeamSpaceError>;
    readonly update: (input: TeamSpaceUpdateInput) => Effect.Effect<TeamEntry, TeamSpaceError>;
    readonly remove: (id: TeamEntryId) => Effect.Effect<void, TeamSpaceError>;
    readonly reportWork: (input: TeamSpaceWorkInput) => Effect.Effect<TeamEntry, TeamSpaceError>;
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
  briefing: Effect.fn("TeamSpace.briefing")(() => Effect.undefined),
  createChannel: Effect.fn("TeamSpace.createChannel")(() => notJoined),
  post: Effect.fn("TeamSpace.post")(() => notJoined),
  update: Effect.fn("TeamSpace.update")(() => notJoined),
  remove: Effect.fn("TeamSpace.remove")(() => notJoined),
  reportWork: Effect.fn("TeamSpace.reportWork")(() => notJoined),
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
  const turn = yield* Semaphore.make(1);

  const accept = (event: TeamSpaceEvent) =>
    turn.withPermit(
      Ref.update(current, (state) => applyTeamSpaceEvent(state, event)).pipe(
        Effect.andThen(PubSub.publish(changes, event)),
      ),
    );

  yield* client.subscribe({}).pipe(
    Stream.timeout(SILENCE_MEANS_DISCONNECTED),
    Stream.runForEach(accept),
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

  const call = <A>(effect: Effect.Effect<A, TeamSpaceError | RpcClientError.RpcClientError>) =>
    effect.pipe(
      Effect.timeout(ANSWER_WITHIN),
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
    briefing: Effect.fn("TeamSpace.briefing")(function* (cwd) {
      const { space } = yield* Ref.get(current);
      const channel = yield* channelOf(cwd);
      return space === null || channel === undefined
        ? undefined
        : renderTeamBriefing(space, channel);
    }),
    createChannel: Effect.fn("TeamSpace.createChannel")((input) =>
      call(client.createChannel(input)),
    ),
    post: Effect.fn("TeamSpace.post")((input) => call(client.post(input))),
    update: Effect.fn("TeamSpace.update")((input) => call(client.update(input))),
    remove: Effect.fn("TeamSpace.remove")((id) => call(client.remove({ id }))),
    reportWork: Effect.fn("TeamSpace.reportWork")((input) => call(client.reportWork(input))),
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
