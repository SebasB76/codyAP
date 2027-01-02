import { TeamSpaceError } from "@t3tools/contracts/teamSpace";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

const isTeamSpaceError = Schema.is(TeamSpaceError);

export const refuse = (reason: TeamSpaceError["reason"], message: string) =>
  new TeamSpaceError({ reason, message });

export const internal = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.mapError(effect, (cause) =>
    isTeamSpaceError(cause)
      ? cause
      : new TeamSpaceError({
          reason: "internal",
          message: "The team space could not read or save its data.",
          cause,
        }),
  );
