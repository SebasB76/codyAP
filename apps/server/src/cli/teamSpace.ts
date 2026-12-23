import { fromJsonStringPretty } from "@t3tools/shared/schemaJson";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stdio from "effect/Stdio";
import * as Stream from "effect/Stream";
import * as Argument from "effect/cli/Argument";
import * as CliError from "effect/cli/CliError";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as GlobalFlag from "effect/cli/GlobalFlag";

import * as ServerConfig from "../config.ts";
import { expandHomePath } from "../os-jank.ts";
import { TeamMemberName } from "../team/TeamHost.ts";
import { TeamSpaceCredentials } from "../teamSpace/protocol.ts";
import * as TeamSpaceServer from "../teamSpace/TeamSpaceServer.ts";
import * as TeamSpaceStore from "../teamSpace/TeamSpaceStore.ts";
import { teamSpaceFile } from "../teamSpace/teamSpaceFile.ts";
import { baseDirFlag, resolveCliAuthConfig } from "./config.ts";

const DATABASE = "space.sqlite";
const DEFAULT_PORT = 3790;

const encodeInvite = Schema.encodeEffect(Schema.fromJsonString(TeamSpaceCredentials));
const encodeFile = Schema.encodeEffect(fromJsonStringPretty(TeamSpaceCredentials));
const decodeInvite = Schema.decodeEffect(Schema.fromJsonString(TeamSpaceCredentials));

const dataFlag = Flag.String("data").pipe(
  Flag.withDescription("Folder that keeps the team's channels and notes."),
);

const nameArgument = Argument.String("name").pipe(
  Argument.withSchema(TeamMemberName),
  Argument.withDescription("The member's name, as teammates will see it."),
);

const userError = (userMessage: string) => (cause: unknown) =>
  new CliError.UserError({ cause, userMessage });

const layerStore = (data: string) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const folder = path.resolve(yield* expandHomePath(data));
      yield* fs.makeDirectory(folder, { recursive: true, mode: 0o700 });
      return TeamSpaceStore.layer(path.join(folder, DATABASE));
    }),
  );

const serveCommand = Command.make("serve", {
  data: dataFlag,
  host: Flag.String("host").pipe(
    Flag.withDefault("127.0.0.1"),
    Flag.withDescription("Address to listen on. Put HTTPS in front before leaving loopback."),
  ),
  port: Flag.Int("port").pipe(
    Flag.withDefault(DEFAULT_PORT),
    Flag.withDescription("Port to listen on."),
  ),
}).pipe(
  Command.withDescription("Run the team space that every member's server connects to."),
  Command.withHandler(({ data, host, port }) =>
    TeamSpaceServer.layer({ host, port }).pipe(
      Layer.provide(layerStore(data)),
      Layer.launch,
      Effect.mapError(userError(`The team space could not start on ${host}:${port}.`)),
    ),
  ),
);

const inviteCommand = Command.make("invite", {
  name: nameArgument,
  data: dataFlag,
  url: Flag.String("url").pipe(
    Flag.withDefault(`http://127.0.0.1:${DEFAULT_PORT}`),
    Flag.withDescription("Address where the member's server reaches the team space."),
  ),
}).pipe(
  Command.withDescription(
    "Print a member's private invite and cancel their earlier one. Pass it to `team space join`.",
  ),
  Command.withHandler(({ name, data, url }) =>
    TeamSpaceStore.TeamSpaceStore.pipe(
      Effect.flatMap((store) => store.issueToken(name)),
      Effect.flatMap((token) => encodeInvite({ url, token })),
      Effect.provide(layerStore(data)),
      Effect.mapError(userError(`Could not invite ${name}.`)),
      Effect.flatMap(Console.log),
    ),
  ),
);

const revokeCommand = Command.make("revoke", { name: nameArgument, data: dataFlag }).pipe(
  Command.withDescription("Close the team space to a member. What they wrote stays."),
  Command.withHandler(({ name, data }) =>
    TeamSpaceStore.TeamSpaceStore.pipe(
      Effect.flatMap((store) => store.revoke(name)),
      Effect.provide(layerStore(data)),
      Effect.mapError(userError(`Could not close the team space to ${name}.`)),
      Effect.andThen(Console.log(`${name} can no longer open the team space.`)),
    ),
  ),
);

const joinCommand = Command.make("join", { baseDir: baseDirFlag }).pipe(
  Command.withDescription("Connect this server to a team space. Reads the invite from stdin."),
  Command.withHandler(
    Effect.fn("cli.teamSpace.join")(function* (flags) {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const stdio = yield* Stdio.Stdio;
      const config = yield* resolveCliAuthConfig(flags, yield* GlobalFlag.LogLevel, {
        quietLogs: true,
      });
      const credentials = yield* stdio.stdin.pipe(
        Stream.decodeText(),
        Stream.mkString,
        Effect.flatMap((text) => decodeInvite(text.trim())),
        Effect.mapError(
          userError("That is not an invite. Pipe the line `t3 team space invite` printed."),
        ),
      );
      const file = yield* teamSpaceFile.pipe(
        Effect.provideService(ServerConfig.ServerConfig, config),
      );
      yield* fs.makeDirectory(path.dirname(file), { recursive: true }).pipe(
        Effect.andThen(encodeFile(credentials)),
        Effect.flatMap((contents) => fs.writeFileString(file, `${contents}\n`, { mode: 0o600 })),
        Effect.andThen(fs.chmod(file, 0o600)),
        Effect.mapError(userError(`Could not save the invite in ${file}.`)),
      );
      yield* Console.log("Joined. Restart this server to open the team space.");
    }),
  ),
);

export const teamSpaceCommand = Command.make("space").pipe(
  Command.withDescription("Run or join the space a team shares: channels, decisions and tasks."),
  Command.withSubcommands([serveCommand, inviteCommand, joinCommand, revokeCommand]),
);
