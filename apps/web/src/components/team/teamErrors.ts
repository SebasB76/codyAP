import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { TeamSpaceError } from "@t3tools/contracts/teamSpace";
import * as Schema from "effect/Schema";
import { msg } from "gt-react";

import type { MessageResolver } from "../../i18n/messages";

const isTeamSpaceError = Schema.is(TeamSpaceError);

const teamErrorMessage = (error: unknown, resolve: MessageResolver): string => {
  const fallback = () =>
    errorDisplayMessage(error, resolve) ?? resolve(msg("Something went wrong. Try again."));
  if (!isTeamSpaceError(error)) return fallback();
  switch (error.reason) {
    case "offline":
      return resolve(msg("The team space is not answering. Try again in a moment."));
    case "name_taken":
      return resolve(msg("That name is already taken."));
    case "repository_taken":
      return resolve(msg("Another channel already follows that repository."));
    case "not_yours":
      return resolve(msg("Only the person who wrote it can delete it."));
    case "no_model":
      return resolve(msg("Connect Claude or Codex in Settings before asking your agent."));
    case "member_offline":
      return resolve(msg("The server where that work lives is not connected."));
    case "already_answered":
      return resolve(msg("Someone already answered that question."));
    case "too_large":
      return resolve(msg("That file is too big. The limit is 8 MB."));
    case "too_many":
      return resolve(
        msg("Too many specialists are already working on this. Wait for one to finish."),
      );
    case "unauthorized":
      return resolve(msg("This server no longer has access to the team space."));
    default:
      return fallback();
  }
};

export const teamFailure = (
  result: AtomCommandResult<unknown, unknown>,
  resolve: MessageResolver,
): string | null =>
  result._tag === "Success"
    ? null
    : isAtomCommandInterrupted(result)
      ? resolve(msg("It was interrupted. Try again."))
      : teamErrorMessage(squashAtomCommandFailure(result), resolve);
