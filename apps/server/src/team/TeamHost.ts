import { fromJsonStringPretty } from "@t3tools/shared/schemaJson";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NetService from "@t3tools/shared/Net";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import * as ProcessRunner from "../processRunner.ts";

const TEAM_FILE = "/etc/t3code-team/team.json";
const CADDY_FILE = "/etc/caddy/Caddyfile";
const CADDY_ROUTES_DIR = "/etc/caddy/t3code-team";
const MEMBER_GROUP = "t3code-team";
const MEMBER_PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";
const FIRST_PORT = 23801;
const LAST_PORT = 23999;

export const TeamMemberName = Schema.String.check(
  Schema.isPattern(/^[a-z]([a-z0-9-]{0,29}[a-z0-9])?$/),
);
export const TeamDomain = Schema.String.check(
  Schema.isPattern(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/),
);

const TeamMember = Schema.Struct({ name: TeamMemberName, port: Schema.Int });
type TeamMember = typeof TeamMember.Type;

const TeamFile = Schema.Struct({ domain: TeamDomain, members: Schema.Array(TeamMember) });
type TeamFile = typeof TeamFile.Type;
const decodeTeamFile = Schema.decodeEffect(Schema.fromJsonString(TeamFile));
const encodeTeamFile = Schema.encodeEffect(fromJsonStringPretty(TeamFile));

const PairingLink = Schema.Struct({ pairUrl: Schema.String, expiresAt: Schema.String });
const decodePairingLink = Schema.decodeEffect(Schema.fromJsonString(PairingLink));

export class TeamHostUnsupportedError extends Schema.TaggedError<TeamHostUnsupportedError>()(
  "TeamHostUnsupportedError",
  {},
) {
  override get message(): string {
    return "`t3 team` manages Linux accounts and system services. Run it as root on Linux with systemd.";
  }
}

export class TeamCaddyMissingError extends Schema.TaggedError<TeamCaddyMissingError>()(
  "TeamCaddyMissingError",
  {},
) {
  override get message(): string {
    return `${CADDY_FILE} does not exist. Install Caddy from its official package, then run this again.`;
  }
}

export class TeamNotSetUpError extends Schema.TaggedError<TeamNotSetUpError>()(
  "TeamNotSetUpError",
  {},
) {
  override get message(): string {
    return "This machine has no team yet. Run `t3 team init <domain>` first.";
  }
}

export class TeamMemberExistsError extends Schema.TaggedError<TeamMemberExistsError>()(
  "TeamMemberExistsError",
  { member: Schema.String },
) {
  override get message(): string {
    return `${this.member} is already on the team. Run \`t3 team invite ${this.member}\` for a new link.`;
  }
}

export class TeamMemberMissingError extends Schema.TaggedError<TeamMemberMissingError>()(
  "TeamMemberMissingError",
  { member: Schema.String },
) {
  override get message(): string {
    return `${this.member} is not on the team. Run \`t3 team list\` to see who is.`;
  }
}

export class TeamAccountTakenError extends Schema.TaggedError<TeamAccountTakenError>()(
  "TeamAccountTakenError",
  { member: Schema.String },
) {
  override get message(): string {
    return `The Linux account ${this.member} exists and was not created by \`t3 team\`. Pick another name.`;
  }
}

export class TeamPortsExhaustedError extends Schema.TaggedError<TeamPortsExhaustedError>()(
  "TeamPortsExhaustedError",
  {},
) {
  override get message(): string {
    return `No free port between ${FIRST_PORT} and ${LAST_PORT}.`;
  }
}

export class TeamServerSilentError extends Schema.TaggedError<TeamServerSilentError>()(
  "TeamServerSilentError",
  { member: Schema.String, cause: Schema.Defect() },
) {
  override get message(): string {
    return `The server of ${this.member} did not answer. See \`journalctl -u ${memberUnit(this.member)}\`, then run \`t3 team remove ${this.member}\` and add them again.`;
  }
}

export class TeamStepError extends Schema.TaggedError<TeamStepError>()("TeamStepError", {
  step: Schema.String,
  exitCode: Schema.optional(Schema.Number),
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message(): string {
    return this.exitCode === undefined
      ? `Could not ${this.step}.`
      : `Could not ${this.step} (exit code ${this.exitCode}).`;
  }
}

export const TeamHostError = Schema.Union([
  TeamHostUnsupportedError,
  TeamCaddyMissingError,
  TeamNotSetUpError,
  TeamMemberExistsError,
  TeamMemberMissingError,
  TeamAccountTakenError,
  TeamPortsExhaustedError,
  TeamServerSilentError,
  TeamStepError,
]);
export type TeamHostError = typeof TeamHostError.Type;

export interface TeamInvite {
  readonly name: string;
  readonly pairUrl: string;
  readonly expiresAt: string;
}

export interface TeamMemberStatus {
  readonly name: string;
  readonly url: string;
  readonly state: string;
  readonly memoryBytes: number | undefined;
}

export class TeamHost extends Context.Service<
  TeamHost,
  {
    readonly init: (domain: string) => Effect.Effect<void, TeamHostError>;
    readonly add: (name: string) => Effect.Effect<TeamInvite, TeamHostError>;
    readonly invite: (name: string) => Effect.Effect<TeamInvite, TeamHostError>;
    readonly remove: (name: string) => Effect.Effect<void, TeamHostError>;
    readonly list: Effect.Effect<ReadonlyArray<TeamMemberStatus>, TeamHostError>;
  }
>()("t3/team/TeamHost") {}

const memberUnit = (name: string) => `t3code-member-${name}.service`;
const memberSocket = (name: string) => `t3code-member-${name}.socket`;
const systemdPath = (unit: string) => `/etc/systemd/system/${unit}`;
const memberHost = (team: TeamFile, name: string) => `${name}.${team.domain}`;

const quoteSystemdWord = (word: string) =>
  `"${word.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("%", "%%").replaceAll("$", "$$$$")}"`;

const renderMemberUnit = (member: TeamMember, program: ReadonlyArray<string>) =>
  [
    "[Unit]",
    `Description=T3 Code server for ${member.name}`,
    `Requires=${memberSocket(member.name)}`,
    "Wants=network-online.target",
    `After=network-online.target ${memberSocket(member.name)}`,
    "StartLimitIntervalSec=0",
    "",
    "[Service]",
    `User=${member.name}`,
    "WorkingDirectory=~",
    "Environment=T3CODE_HOST=127.0.0.1",
    `Environment=T3CODE_PORT=${member.port}`,
    `ExecStart=${[...program, "serve"].map(quoteSystemdWord).join(" ")}`,
    "StandardOutput=null",
    "KillMode=mixed",
    "OOMPolicy=continue",
    "Restart=always",
    "RestartSec=5",
    "UMask=0077",
    "PrivateTmp=yes",
    "ProtectProc=invisible",
    "",
    "[Install]",
    "WantedBy=multi-user.target",
    "",
  ].join("\n");

const renderMemberSocket = (member: TeamMember) =>
  [
    "[Unit]",
    `Description=T3 Code address for ${member.name}`,
    "",
    "[Socket]",
    `ListenStream=127.0.0.1:${member.port}`,
    "TriggerLimitIntervalSec=0",
    "",
    "[Install]",
    "WantedBy=sockets.target",
    "",
  ].join("\n");

const memberRoutePath = (name: string) => `${CADDY_ROUTES_DIR}/${name}.caddy`;

const renderCaddyRoute = (team: TeamFile, member: TeamMember) =>
  [`${memberHost(team, member.name)} {`, `\treverse_proxy 127.0.0.1:${member.port}`, "}", ""].join(
    "\n",
  );

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const runner = yield* ProcessRunner.ProcessRunner;
  const net = yield* NetService.NetService;
  const http = yield* HttpClient.HttpClient;
  const platform = yield* HostProcess.Platform;
  const userId = yield* HostProcess.UserId;
  const executable = yield* HostProcess.ExecutablePath;
  const isSingleExecutable = yield* HostProcess.IsExecutable;
  const entry = (yield* HostProcess.Arguments)[1];

  const requireRoot =
    platform === "linux" && userId === 0
      ? Effect.void
      : Effect.fail(new TeamHostUnsupportedError({}));

  const attempt = <A, E, R>(step: string, effect: Effect.Effect<A, E, R>) =>
    Effect.mapError(effect, (cause) => new TeamStepError({ step, cause }));

  const program = attempt(
    "find the t3 program",
    isSingleExecutable || entry === undefined
      ? Effect.succeed([executable])
      : Effect.map(fs.realPath(entry), (script) => [executable, script]),
  );

  const run = Effect.fn("TeamHost.run")(function* (
    step: string,
    command: string,
    args: ReadonlyArray<string>,
  ) {
    const result = yield* attempt(
      step,
      runner.run({ command, args, cwd: "/", timeout: "60 seconds" }),
    );
    if (result.code !== 0) {
      return yield* new TeamStepError({ step, exitCode: Number(result.code) });
    }
    return result.stdout;
  });

  const readTeam = Effect.fn("TeamHost.readTeam")(function* () {
    if (!(yield* attempt("read the team file", fs.exists(TEAM_FILE)))) return undefined;
    return yield* attempt(
      "read the team file",
      fs.readFileString(TEAM_FILE).pipe(Effect.flatMap(decodeTeamFile)),
    );
  });

  const requireTeam = Effect.fn("TeamHost.requireTeam")(function* () {
    yield* requireRoot;
    return (yield* readTeam()) ?? (yield* new TeamNotSetUpError({}));
  });

  const requireMember = Effect.fn("TeamHost.requireMember")(function* (name: string) {
    const team = yield* requireTeam();
    if (!team.members.some((member) => member.name === name)) {
      return yield* new TeamMemberMissingError({ member: name });
    }
    return team;
  });

  const saveTeam = Effect.fn("TeamHost.saveTeam")(function* (team: TeamFile) {
    yield* attempt(
      "save the team file",
      fs.makeDirectory("/etc/t3code-team", { recursive: true }).pipe(
        Effect.andThen(encodeTeamFile(team)),
        Effect.flatMap((contents) => fs.writeFileString(TEAM_FILE, `${contents}\n`)),
      ),
    );
  });

  const publishRoutes = Effect.fn("TeamHost.publishRoutes")(function* (team: TeamFile) {
    yield* attempt(
      "write the Caddy routes",
      fs
        .makeDirectory(CADDY_ROUTES_DIR, { recursive: true })
        .pipe(
          Effect.andThen(
            Effect.forEach(
              team.members,
              (member) =>
                fs.writeFileString(memberRoutePath(member.name), renderCaddyRoute(team, member)),
              { discard: true },
            ),
          ),
        ),
    );
    yield* run("reload Caddy", "systemctl", ["reload-or-restart", "caddy"]);
  });

  const accountExists = (name: string) =>
    attempt(
      "look up the Linux account",
      runner.run({ command: "getent", args: ["passwd", name], timeout: "10 seconds" }),
    ).pipe(Effect.map((result) => result.code === 0));

  const ensureAccount = Effect.fn("TeamHost.ensureAccount")(function* (name: string) {
    if (yield* accountExists(name)) {
      const groups = yield* run("read the account's groups", "id", ["-nG", name]);
      if (!groups.trim().split(/\s+/).includes(MEMBER_GROUP)) {
        return yield* new TeamAccountTakenError({ member: name });
      }
      return;
    }
    yield* run("create the team group", "groupadd", ["--force", MEMBER_GROUP]);
    yield* run("create the Linux account", "useradd", [
      "--create-home",
      "--shell",
      "/bin/bash",
      "--groups",
      MEMBER_GROUP,
      name,
    ]);
    yield* run("close the home folder to others", "chmod", ["700", yield* memberHome(name)]);
  });

  const memberHome = Effect.fn("TeamHost.memberHome")(function* (name: string) {
    const account = yield* run("look up the Linux account", "getent", ["passwd", name]);
    const home = account.trim().split(":")[5];
    return home ?? (yield* new TeamStepError({ step: "find the home folder" }));
  });

  const runAsMember = Effect.fn("TeamHost.runAsMember")(function* (
    step: string,
    name: string,
    args: ReadonlyArray<string>,
  ) {
    const home = yield* memberHome(name);
    return yield* run(step, "runuser", [
      "-u",
      name,
      "--",
      "env",
      "-i",
      `--chdir=${home}`,
      `HOME=${home}`,
      `USER=${name}`,
      `LOGNAME=${name}`,
      `PATH=${MEMBER_PATH}`,
      ...(yield* program),
      ...args,
    ]);
  });

  const pickPort = Effect.fn("TeamHost.pickPort")(function* (team: TeamFile) {
    const taken = new Set(team.members.map((member) => member.port));
    for (let port = FIRST_PORT; port <= LAST_PORT; port += 1) {
      if (!taken.has(port) && (yield* net.isPortAvailableOnLoopback(port))) return port;
    }
    return yield* new TeamPortsExhaustedError({});
  });

  const awaitServer = (member: TeamMember) =>
    http.get(`http://127.0.0.1:${member.port}/.well-known/t3/environment`).pipe(
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.retry({ schedule: Schedule.spaced("500 millis"), times: 120 }),
      Effect.mapError((cause) => new TeamServerSilentError({ member: member.name, cause })),
      Effect.asVoid,
    );

  const createInvite = Effect.fn("TeamHost.createInvite")(function* (team: TeamFile, name: string) {
    const output = yield* runAsMember("create the invite", name, [
      "auth",
      "pairing",
      "create",
      "--base-url",
      `https://${memberHost(team, name)}`,
      "--ttl",
      "24h",
      "--label",
      "Team invite",
      "--json",
    ]);
    const link = yield* attempt("read the invite", decodePairingLink(output));
    return { name, ...link } satisfies TeamInvite;
  });

  const init = Effect.fn("TeamHost.init")(function* (domain: string) {
    yield* requireRoot;
    if (!(yield* attempt("read the Caddyfile", fs.exists(CADDY_FILE)))) {
      return yield* new TeamCaddyMissingError({});
    }
    const team = { domain, members: (yield* readTeam())?.members ?? [] };
    yield* saveTeam(team);
    const importLine = `import ${CADDY_ROUTES_DIR}/*.caddy`;
    const caddyfile = yield* attempt("read the Caddyfile", fs.readFileString(CADDY_FILE));
    if (!caddyfile.split("\n").some((line) => line.trim() === importLine)) {
      yield* attempt(
        "write the Caddyfile",
        fs.writeFileString(CADDY_FILE, `${caddyfile.trimEnd()}\n\n${importLine}\n`),
      );
    }
    yield* publishRoutes(team);
  });

  const add = Effect.fn("TeamHost.add")(function* (name: string) {
    const team = yield* requireTeam();
    if (team.members.some((member) => member.name === name)) {
      return yield* new TeamMemberExistsError({ member: name });
    }
    yield* ensureAccount(name);
    yield* runAsMember("name the member's environment", name, ["environment", "name", name]);
    const member = { name, port: yield* pickPort(team) };
    const next = { ...team, members: [...team.members, member] };
    const unit = renderMemberUnit(member, yield* program);
    yield* attempt(
      "write the service",
      Effect.all([
        fs.writeFileString(systemdPath(memberUnit(name)), unit),
        fs.writeFileString(systemdPath(memberSocket(name)), renderMemberSocket(member)),
      ]),
    );
    yield* saveTeam(next);
    yield* run("load the service", "systemctl", ["daemon-reload"]);
    yield* run("start the service", "systemctl", [
      "enable",
      "--now",
      memberSocket(name),
      memberUnit(name),
    ]);
    yield* awaitServer(member);
    yield* publishRoutes(next);
    return yield* createInvite(next, name);
  });

  const invite = Effect.fn("TeamHost.invite")(function* (name: string) {
    return yield* createInvite(yield* requireMember(name), name);
  });

  const remove = Effect.fn("TeamHost.remove")(function* (name: string) {
    const team = yield* requireMember(name);
    const next = { ...team, members: team.members.filter((member) => member.name !== name) };
    yield* run("stop the service", "systemctl", [
      "disable",
      "--now",
      memberSocket(name),
      memberUnit(name),
    ]);
    yield* attempt(
      "delete the service",
      Effect.all([
        fs.remove(systemdPath(memberUnit(name)), { force: true }),
        fs.remove(systemdPath(memberSocket(name)), { force: true }),
      ]),
    );
    yield* run("unload the service", "systemctl", ["daemon-reload"]);
    yield* attempt("delete the Caddy route", fs.remove(memberRoutePath(name), { force: true }));
    yield* saveTeam(next);
    yield* publishRoutes(next);
  });

  const list = Effect.gen(function* () {
    const team = yield* requireTeam();
    return yield* Effect.forEach(team.members, (member) =>
      run("read the service state", "systemctl", [
        "show",
        "--property=ActiveState,MemoryCurrent",
        memberUnit(member.name),
      ]).pipe(
        Effect.map((output): TeamMemberStatus => {
          const memory = /^MemoryCurrent=(\d+)$/m.exec(output)?.[1];
          return {
            name: member.name,
            url: `https://${memberHost(team, member.name)}`,
            state: /^ActiveState=(.+)$/m.exec(output)?.[1] ?? "unknown",
            memoryBytes: memory === undefined ? undefined : Number(memory),
          };
        }),
      ),
    );
  }).pipe(Effect.withSpan("TeamHost.list"));

  return TeamHost.of({ init, add, invite, remove, list });
});

export const layer = Layer.effect(TeamHost, make);
