// oxlint-disable effecttsgo/node-builtin-import -- The team space is its own Node HTTP server.
import { TeamSpaceError, type TeamSpaceEvent } from "@t3tools/contracts/teamSpace";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Ref from "effect/Ref";
import * as Stream from "effect/Stream";
import * as HttpRouter from "effect/http/HttpRouter";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as RpcServer from "effect/rpc/RpcServer";
import * as NodeHttp from "node:http";

import { CurrentMember, MemberAuth, TEAM_SPACE_PATH, TeamSpaceRpcs } from "./protocol.ts";
import * as TeamSpaceStore from "./TeamSpaceStore.ts";

const KEEP_ALIVE_EVERY = "1 minute";

const layerMemberAuth = Layer.effect(
  MemberAuth,
  Effect.gen(function* () {
    const store = yield* TeamSpaceStore.TeamSpaceStore;
    return MemberAuth.of((effect, { headers }) =>
      Effect.gen(function* () {
        const token = /^Bearer (.+)$/.exec(headers.authorization ?? "")?.[1];
        const name = token === undefined ? undefined : yield* store.memberOf(token);
        if (name === undefined) {
          return yield* new TeamSpaceError({
            reason: "unauthorized",
            message: "This account is not on the team any more.",
          });
        }
        return yield* Effect.provideService(effect, CurrentMember, { name });
      }),
    );
  }),
);

const layerHandlers = TeamSpaceRpcs.toLayer(
  Effect.gen(function* () {
    const store = yield* TeamSpaceStore.TeamSpaceStore;
    const connections = yield* Ref.make<ReadonlyMap<string, number>>(new Map());

    const members = Effect.gen(function* () {
      const online = yield* Ref.get(connections);
      return (yield* store.members).map((name) => ({ name, online: (online.get(name) ?? 0) > 0 }));
    });

    const countConnection = Effect.fn("TeamSpaceServer.countConnection")(function* (
      name: string,
      change: 1 | -1,
    ) {
      yield* Ref.update(connections, (current) =>
        new Map(current).set(name, (current.get(name) ?? 0) + change),
      );
      yield* PubSub.publish(store.changes, { type: "members", members: yield* members });
    });

    return TeamSpaceRpcs.of({
      subscribe: () =>
        Stream.unwrap(
          Effect.gen(function* () {
            const { name } = yield* CurrentMember;
            const subscription = yield* PubSub.subscribe(store.changes);
            yield* Effect.acquireRelease(countConnection(name, 1), () =>
              countConnection(name, -1).pipe(Effect.ignore),
            );
            const snapshot: TeamSpaceEvent = {
              type: "snapshot",
              snapshot: { me: name, members: yield* members, ...(yield* store.read) },
            };
            const keepAlive = Stream.tick(KEEP_ALIVE_EVERY).pipe(
              Stream.drop(1),
              Stream.mapEffect(() => members),
              Stream.map((current): TeamSpaceEvent => ({ type: "members", members: current })),
            );
            return Stream.concat(
              Stream.succeed(snapshot),
              Stream.merge(Stream.fromSubscription(subscription), keepAlive),
            );
          }),
        ),
      createChannel: (input) =>
        Effect.flatMap(CurrentMember, ({ name }) => store.createChannel(name, input)),
      post: (input) => Effect.flatMap(CurrentMember, ({ name }) => store.post(name, input)),
      update: (input) => store.update(input),
      remove: ({ id }) => Effect.flatMap(CurrentMember, ({ name }) => store.remove(name, id)),
      reportWork: (input) =>
        Effect.flatMap(CurrentMember, ({ name }) => store.reportWork(name, input)),
      search: (input) => Effect.map(store.search(input), (entries) => ({ entries })),
    });
  }),
);

export const layer = (options: { readonly host: string; readonly port: number }) =>
  HttpRouter.serve(
    RpcServer.layerHttp({ group: TeamSpaceRpcs, path: TEAM_SPACE_PATH, protocol: "http" }).pipe(
      Layer.provide(layerHandlers),
      Layer.provide(layerMemberAuth),
      Layer.provide(RpcSerialization.layerNdjson),
    ),
    { disableLogger: true },
  ).pipe(Layer.provide(NodeHttpServer.layer(NodeHttp.createServer, options)));
