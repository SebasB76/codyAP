// oxlint-disable effecttsgo/node-builtin-import -- The team space is its own Node HTTP server.
import { type TeamEntry, TeamSpaceError, type TeamSpaceEvent } from "@t3tools/contracts/teamSpace";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Ref from "effect/Ref";
import * as Stream from "effect/Stream";
import * as HttpRouter from "effect/http/HttpRouter";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as RpcServer from "effect/rpc/RpcServer";
import * as NodeHttp from "node:http";

import {
  CurrentMember,
  MemberAuth,
  TEAM_SPACE_PATH,
  type TeamFavor,
  type TeamFavorEvent,
  TeamFavorId,
  type TeamFavorOutcome,
  TeamSpaceRpcs,
} from "./protocol.ts";
import { answerText } from "./teamQuestions.ts";
import * as TeamCatalogStore from "./TeamCatalogStore.ts";
import * as TeamSpaceStore from "./TeamSpaceStore.ts";

const KEEP_ALIVE_EVERY = "1 minute";
const FAVOR_WITHIN = "2 minutes";

interface AskedFavor {
  readonly owner: string;
  readonly event: TeamFavorEvent;
}

interface PendingFavor {
  readonly owner: string;
  readonly outcome: Deferred.Deferred<TeamFavorOutcome>;
}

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
    const catalog = yield* TeamCatalogStore.TeamCatalogStore;
    const asMember = <A, E, R>(use: (name: string) => Effect.Effect<A, E, R>) =>
      Effect.flatMap(CurrentMember, ({ name }) => use(name));
    const random = yield* SecureRandom.SecureRandom;
    const favors = yield* PubSub.unbounded<AskedFavor>();
    const pending = new Map<TeamFavorId, PendingFavor>();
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

    const askOwner = Effect.fn("TeamSpaceServer.askOwner")(function* (
      { author: { member: owner }, thread }: TeamEntry,
      favor: TeamFavor,
    ) {
      const { name: by } = yield* CurrentMember;
      if (thread === null) {
        return yield* new TeamSpaceError({
          reason: "not_found",
          message: "That entry is not an agent's work.",
        });
      }
      const away = new TeamSpaceError({
        reason: "member_offline",
        message: `${owner}'s server is not connected, and the work lives there.`,
      });
      if (((yield* Ref.get(connections)).get(owner) ?? 0) === 0) return yield* away;
      const id = TeamFavorId.make(yield* random.uuidV4());
      const outcome = yield* Deferred.make<TeamFavorOutcome>();
      pending.set(id, { owner, outcome });
      const event: TeamFavorEvent = { type: "favor", id, thread, by, favor };
      yield* PubSub.publish(favors, { owner, event });
      const settled = yield* Deferred.await(outcome).pipe(
        Effect.timeoutOrElse({ duration: FAVOR_WITHIN, orElse: () => Effect.fail(away) }),
        Effect.ensuring(Effect.sync(() => pending.delete(id))),
      );
      return settled.type === "refused" ? yield* settled.error : settled;
    });

    return TeamSpaceRpcs.of({
      subscribe: () =>
        Stream.unwrap(
          Effect.gen(function* () {
            const { name } = yield* CurrentMember;
            const subscription = yield* PubSub.subscribe(store.changes);
            const asked = yield* PubSub.subscribe(favors);
            yield* Effect.acquireRelease(countConnection(name, 1), () =>
              countConnection(name, -1).pipe(Effect.ignore),
            );
            const snapshot: TeamSpaceEvent = {
              type: "snapshot",
              snapshot: {
                me: name,
                members: yield* members,
                ...(yield* store.read),
                ...(yield* catalog.read),
              },
            };
            const keepAlive = Stream.tick(KEEP_ALIVE_EVERY).pipe(
              Stream.drop(1),
              Stream.mapEffect(() => members),
              Stream.map((current): TeamSpaceEvent => ({ type: "members", members: current })),
            );
            const ownFavors = Stream.fromSubscription(asked).pipe(
              Stream.filter(({ owner }) => owner === name),
              Stream.map(({ event }) => event),
            );
            return Stream.concat(
              Stream.succeed(snapshot),
              Stream.fromSubscription(subscription).pipe(
                Stream.merge(keepAlive),
                Stream.merge(ownFavors),
              ),
            );
          }),
        ),
      createChannel: (input) => asMember((name) => store.createChannel(name, input)),
      post: (input) => asMember((name) => store.post(name, input)),
      update: (input) => store.update(input),
      remove: ({ id }) => asMember((name) => store.remove(name, id)),
      reportWork: (input) => asMember((name) => store.reportWork(name, input)),
      reply: (input) => asMember((name) => store.reply(name, input)),
      requestApproval: (input) => asMember((name) => store.requestApproval(name, input)),
      decide: (input) => asMember((name) => store.decide(name, input)),
      markSent: ({ id }) => asMember((name) => store.markSent(name, id)),
      settleDeliveries: ({ ids }) => asMember((name) => store.settleDeliveries(name, ids)),
      saveSpecialist: (input) => catalog.saveSpecialist(input),
      removeSpecialist: ({ id }) => catalog.removeSpecialist(id),
      saveRoutine: (input) => asMember((name) => catalog.saveRoutine(name, input)),
      removeRoutine: ({ id }) => catalog.removeRoutine(id),
      claimRoutine: (input) => asMember((name) => catalog.claimRoutine(name, input)),
      failRoutine: (input) => asMember((name) => catalog.failRoutine(name, input)),
      saveCustomer: (input) => asMember((name) => catalog.saveCustomer(name, input)),
      removeCustomer: ({ id }) => catalog.removeCustomer(id),
      upload: (input) => asMember((name) => catalog.upload(name, input)),
      download: ({ id }) => catalog.download(id),
      answer: Effect.fn("TeamSpaceServer.answer")(function* ({ id, requestId, answers }) {
        const { name } = yield* CurrentMember;
        const entry = yield* store.entry(id);
        if (entry.request?.id !== requestId) {
          return yield* new TeamSpaceError({
            reason: "already_answered",
            message: "That question was already answered.",
          });
        }
        yield* askOwner(entry, { type: "answer", requestId, answers });
        return yield* store.recordAnswer(id, entry.request, {
          member: name,
          text: answerText(entry.request.questions, answers),
        });
      }),
      takeOver: Effect.fn("TeamSpaceServer.takeOver")(function* ({ id }) {
        const settled = yield* askOwner(yield* store.entry(id), { type: "hand-over" });
        if (settled.type === "handed-over") return settled.handover;
        return yield* new TeamSpaceError({
          reason: "internal",
          message: "The work did not arrive.",
        });
      }),
      settleFavor: Effect.fn("TeamSpaceServer.settleFavor")(function* ({ id, outcome }) {
        const { name } = yield* CurrentMember;
        const favor = pending.get(id);
        if (favor?.owner === name) yield* Deferred.succeed(favor.outcome, outcome);
      }),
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
