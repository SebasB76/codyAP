import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Argument from "effect/cli/Argument";
import * as CliError from "effect/cli/CliError";
import * as Command from "effect/cli/Command";

import * as ProcessRunner from "../processRunner.ts";
import * as TeamHost from "../team/TeamHost.ts";

const runWithTeamHost = <A>(
  use: (host: TeamHost.TeamHost["Service"]) => Effect.Effect<A, TeamHost.TeamHostError>,
) =>
  TeamHost.TeamHost.pipe(
    Effect.flatMap(use),
    Effect.mapError(
      (error) => new CliError.UserError({ cause: error, userMessage: error.message }),
    ),
    Effect.provide(TeamHost.layer.pipe(Layer.provide(ProcessRunner.layer))),
  );

const nameArgument = Argument.String("name").pipe(
  Argument.withSchema(TeamHost.TeamMemberName),
  Argument.withDescription(
    "The member's name, in lowercase letters, digits and hyphens. It becomes their Linux account and subdomain.",
  ),
);

const domainArgument = Argument.String("domain").pipe(
  Argument.withSchema(TeamHost.TeamDomain),
  Argument.withDescription(
    "The domain whose subdomains point to this machine, such as agents.example.com.",
  ),
);

const formatInvite = (invite: TeamHost.TeamInvite) =>
  [
    `Send this link to ${invite.name}. It works once and expires at ${invite.expiresAt}.`,
    "",
    invite.pairUrl,
    "",
    "They sign in to their own Claude or Codex account in Settings > Providers.",
  ].join("\n");

const initCommand = Command.make("init", { domain: domainArgument }).pipe(
  Command.withDescription("Prepare this machine for a team, or change its domain."),
  Command.withHandler(({ domain }) =>
    runWithTeamHost((host) => host.init(domain)).pipe(
      Effect.andThen(
        Console.log(
          `Team ready at ${domain}. Point *.${domain} to this machine, then run \`t3 team add <name>\`.`,
        ),
      ),
    ),
  ),
);

const addCommand = Command.make("add", { name: nameArgument }).pipe(
  Command.withDescription(
    "Give someone their own account and T3 Code server, and print their invite.",
  ),
  Command.withHandler(({ name }) =>
    runWithTeamHost((host) => host.add(name)).pipe(
      Effect.flatMap((invite) => Console.log(formatInvite(invite))),
    ),
  ),
);

const inviteCommand = Command.make("invite", { name: nameArgument }).pipe(
  Command.withDescription("Print a new one-time link for a member."),
  Command.withHandler(({ name }) =>
    runWithTeamHost((host) => host.invite(name)).pipe(
      Effect.flatMap((invite) => Console.log(formatInvite(invite))),
    ),
  ),
);

const removeCommand = Command.make("remove", { name: nameArgument }).pipe(
  Command.withDescription("Stop a member's server and close their address. Their files stay."),
  Command.withHandler(({ name }) =>
    runWithTeamHost((host) => host.remove(name)).pipe(
      Effect.andThen(
        Console.log(
          `Removed ${name}. Their home folder and sign-ins stay: \`t3 team add ${name}\` brings them back, \`userdel --remove ${name}\` deletes them.`,
        ),
      ),
    ),
  ),
);

const formatMember = (member: TeamHost.TeamMemberStatus) =>
  [
    member.name,
    member.state,
    member.memoryBytes === undefined
      ? "memory unknown"
      : `${Math.round(member.memoryBytes / 1024 / 1024)} MiB`,
    member.url,
  ].join("  ");

const listCommand = Command.make("list").pipe(
  Command.withDescription("Show each member's address, service state and memory."),
  Command.withHandler(() =>
    runWithTeamHost((host) => host.list).pipe(
      Effect.flatMap((members) =>
        Console.log(
          members.length === 0 ? "No members yet." : members.map(formatMember).join("\n"),
        ),
      ),
    ),
  ),
);

export const teamCommand = Command.make("team").pipe(
  Command.withDescription("Host a T3 Code server for each person on a team (Linux, as root)."),
  Command.withSubcommands([initCommand, addCommand, inviteCommand, listCommand, removeCommand]),
);
