import type { TeamRoutine } from "@t3tools/contracts/teamSpace";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schedule from "effect/Schedule";

import { currentFixedTimeSlot } from "../scheduledTasks/Schedule.ts";
import { forkParked } from "../serverActivation.ts";
import { askTeamAgent } from "./askTeamAgent.ts";
import * as TeamSpace from "./TeamSpace.ts";

const LOOK_EVERY = "20 seconds";
const FAILURE_MAX = 500;

export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const team = yield* TeamSpace.TeamSpace;
    if (!team.joined) return;

    const run = Effect.fn("TeamRoutines.run")(
      function* (routine: TeamRoutine, now: DateTime.DateTime) {
        const slot = currentFixedTimeSlot({ type: "fixed_time", ...routine.schedule }, now);
        if (slot === null) return;
        const at = DateTime.formatIso(DateTime.toUtc(slot));
        if (routine.changedAt >= at || (routine.lastRunAt !== null && routine.lastRunAt >= at)) {
          return;
        }
        if (!(yield* team.claimRoutine({ id: routine.id, slot: at }))) return;
        yield* askTeamAgent({
          channelId: routine.channelId,
          text: routine.request,
          specialistId: routine.specialistId,
        }).pipe(
          Effect.tapError(({ message }) =>
            team.failRoutine({ id: routine.id, failure: message.slice(0, FAILURE_MAX) }),
          ),
        );
      },
      Effect.catchCause((cause) => Effect.logWarning("a team routine did not start", { cause })),
    );

    const runDue = Effect.gen(function* () {
      const { connected, space } = yield* team.state;
      if (!connected || space === null) return;
      const now = DateTime.setZone(yield* DateTime.now, DateTime.zoneMakeLocal());
      const active = new Set(
        space.specialists.filter((specialist) => specialist.active).map(({ id }) => id),
      );
      yield* Effect.forEach(
        space.routines.filter(
          ({ owner, specialistId }) => owner === space.me && active.has(specialistId),
        ),
        (routine) => run(routine, now),
        { discard: true },
      );
    });

    yield* forkParked(runDue.pipe(Effect.repeat(Schedule.spaced(LOOK_EVERY))));
  }),
);
