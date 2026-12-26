import { fromJsonStringPretty } from "@t3tools/shared/schemaJson";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NetService from "@t3tools/shared/Net";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import * as ProcessRunner from "../processRunner.ts";
import { TEAM_SPACE_FILE_VARIABLE } from "../teamSpace/teamSpaceFile.ts";

const TEAM_FILE = "/etc/t3code-team/team.json";
const CADDY_FILE = "/etc/caddy/Caddyfile";
const CADDY_ROUTES_DIR = "/etc/caddy/t3code-team";
const CADDY_DROP_IN_DIR = "/etc/systemd/system/caddy.service.d";
const CADDY_ADMIN_OPTION = "admin unix//run/caddy/admin.sock";
const CADDY_DEFAULT_ADMIN_URL = "http://127.0.0.1:2019/config/";
const UNPRIVILEGED_PORT_FILE = "/proc/sys/net/ipv4/ip_unprivileged_port_start";
const MEMBER_GROUP = "t3code-team";
const MEMBER_PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";
const SPACE_ACCOUNT = "t3code-space";
const SPACE_UNIT = "t3code-team-space.service";
const SPACE_DIR = "/var/lib/t3code-team-space";
const SPACE_PORT = 699;
const SPACE_URL = `http://127.0.0.1:${SPACE_PORT}`;
const SPACE_INVITES_DIR = "/etc/t3code-team/space";
const FIRST_PORT = 700;
const LAST_PORT = 898;

export const TeamMemberName = Schema.String.check(
  Schema.isPattern(/^(?!(?:admin|sudo|wheel)$)[a-z]([a-z0-9-]{0,29}[a-z0-9])?$/),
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

class TeamHostUnsupportedError extends Schema.TaggedError<TeamHostUnsupportedError>()(
  "TeamHostUnsupportedError",
  {},
) {
  override get message(): string {
    return "`t3 team` manages Linux accounts and system services. Run it as root on Linux with systemd.";
  }
}

class TeamCaddyMissingError extends Schema.TaggedError<TeamCaddyMissingError>()(
  "TeamCaddyMissingError",
  {},
) {
  override get message(): string {
    return `${CADDY_FILE} does not exist. Install Caddy from its official package, then run this again.`;
  }
}

class TeamNotSetUpError extends Schema.TaggedError<TeamNotSetUpError>()("TeamNotSetUpError", {}) {
  override get message(): string {
    return "This machine has no team yet. Run `t3 team init <domain>` first.";
  }
}

class TeamMemberExistsError extends Schema.TaggedError<TeamMemberExistsError>()(
  "TeamMemberExistsError",
  { member: Schema.String },
) {
  override get message(): string {
    return `${this.member} is already on the team. Run \`t3 team invite ${this.member}\` for a new link.`;
  }
}

class TeamMemberMissingError extends Schema.TaggedError<TeamMemberMissingError>()(
  "TeamMemberMissingError",
  { member: Schema.String },
) {
  override get message(): string {
    return `${this.member} is not on the team. Run \`t3 team list\` to see who is.`;
  }
}

class TeamAccountTakenError extends Schema.TaggedError<TeamAccountTakenError>()(
  "TeamAccountTakenError",
  { member: Schema.String },
) {
  override get message(): string {
    return `The Linux account ${this.member} exists and was not created by \`t3 team\`. Pick another name.`;
  }
}

class TeamProgramWritableError extends Schema.TaggedError<TeamProgramWritableError>()(
  "TeamProgramWritableError",
  { path: Schema.String },
) {
  override get message(): string {
    return `Someone other than root can change ${this.path}, and root runs it for every member. Give t3's folder to root with \`chown -R root:root\` and \`chmod -R go-w\`, then run this again.`;
  }
}

class TeamCaddyAdminOpenError extends Schema.TaggedError<TeamCaddyAdminOpenError>()(
  "TeamCaddyAdminOpenError",
  {},
) {
  override get message(): string {
    return `Caddy still accepts configuration on ${CADDY_DEFAULT_ADMIN_URL}, so any member could take over another member's address. Set \`${CADDY_ADMIN_OPTION}\` in the global options of ${CADDY_FILE}, then run this again.`;
  }
}

class TeamPortsUnprotectedError extends Schema.TaggedError<TeamPortsUnprotectedError>()(
  "TeamPortsUnprotectedError",
  {},
) {
  override get message(): string {
    return "This machine lets every account open ports below 1024, so a member could take another member's port. Set the sysctl net.ipv4.ip_unprivileged_port_start to 1024, then run this again.";
  }
}

class TeamPortsExhaustedError extends Schema.TaggedError<TeamPortsExhaustedError>()(
  "TeamPortsExhaustedError",
  {},
) {
  override get message(): string {
    return `No free port between ${FIRST_PORT} and ${LAST_PORT}.`;
  }
}

class TeamServerSilentError extends Schema.TaggedError<TeamServerSilentError>()(
  "TeamServerSilentError",
  { member: Schema.String, cause: Schema.Defect() },
) {
  override get message(): string {
    return `The server of ${this.member} did not answer. See \`journalctl -u ${memberUnit(this.member)}\`, then add them again.`;
  }
}

class TeamStepError extends Schema.TaggedError<TeamStepError>()("TeamStepError", {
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
  TeamProgramWritableError,
  TeamCaddyAdminOpenError,
  TeamPortsUnprotectedError,
  TeamPortsExhaustedError,
  TeamServerSilentError,
  TeamStepError,
]);
export type TeamHostError = typeof TeamHostError.Type;

export interface TeamInvite {
  readonly name: string;
  readonly pairUrl: string;
  readonly expiresAt: string;
  readonly restored: boolean;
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
    readonly init: (
      domain: string,
    ) => Effect.Effect<{ readonly gitHubReady: boolean }, TeamHostError>;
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

const spaceInvitePath = (name: string) => `${SPACE_INVITES_DIR}/${name}.json`;

const quoteSystemdWord = (word: string) =>
  `"${word.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("%", "%%").replaceAll("$", "$$$$")}"`;

const renderMemberUnit = (member: TeamMember, program: ReadonlyArray<string>) =>
  [
    "[Unit]",
    `Description=codyAP server for ${member.name}`,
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
    "Environment=T3CODE_TELEMETRY_TIER=off",
    `Environment=${TEAM_SPACE_FILE_VARIABLE}=${spaceInvitePath(member.name)}`,
    `ExecStart=${[...program, "serve"].map(quoteSystemdWord).join(" ")}`,
    "StandardOutput=null",
    "KillMode=mixed",
    "TimeoutStopSec=20",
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

const renderSpaceUnit = (program: ReadonlyArray<string>) =>
  [
    "[Unit]",
    "Description=Channels and notes the team shares",
    "StartLimitIntervalSec=0",
    "",
    "[Service]",
    `User=${SPACE_ACCOUNT}`,
    `WorkingDirectory=${SPACE_DIR}`,
    `ExecStart=${[...program, "team", "space", "serve", "--data", SPACE_DIR, "--port", String(SPACE_PORT)].map(quoteSystemdWord).join(" ")}`,
    "AmbientCapabilities=CAP_NET_BIND_SERVICE",
    "CapabilityBoundingSet=CAP_NET_BIND_SERVICE",
    "NoNewPrivileges=yes",
    "Restart=always",
    "RestartSec=2",
    "UMask=0077",
    "PrivateTmp=yes",
    "ProtectHome=yes",
    "ProtectProc=invisible",
    "ProtectSystem=strict",
    `ReadWritePaths=${SPACE_DIR}`,
    "",
    "[Install]",
    "WantedBy=multi-user.target",
    "",
  ].join("\n");

const renderMemberSocket = (member: TeamMember) =>
  [
    "[Unit]",
    `Description=codyAP address for ${member.name}`,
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

const renderCaddyDropIn = [
  "[Service]",
  "RuntimeDirectory=caddy",
  "RuntimeDirectoryMode=0700",
  "",
].join("\n");

const withTeamCaddyOptions = (caddyfile: string) => {
  const importLine = `import ${CADDY_ROUTES_DIR}/*.caddy`;
  const lines = caddyfile.trimEnd().split("\n");
  const first = lines.findIndex((line) => line.trim() !== "" && !line.trim().startsWith("#"));
  const hasOptions = lines[first]?.trim() === "{";
  const options = hasOptions ? lines.slice(first + 1, lines.indexOf("}", first)) : [];
  if (!options.some((line) => /^\s*admin\s/.test(line))) {
    if (hasOptions) lines.splice(first + 1, 0, `\t${CADDY_ADMIN_OPTION}`);
    else lines.unshift("{", `\t${CADDY_ADMIN_OPTION}`, "}", "");
  }
  if (!lines.some((line) => line.trim() === importLine)) lines.push("", importLine);
  return `${lines.join("\n")}\n`;
};

const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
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

  const attemptRun = (step: string, command: string, args: ReadonlyArray<string>) =>
    attempt(step, runner.run({ command, args, cwd: "/", timeout: "60 seconds" })).pipe(
      Effect.map((result) => result.code === 0),
    );

  const requireTrustedProgram = Effect.fn("TeamHost.requireTrustedProgram")(function* () {
    const folders = [...new Set((yield* program).map((file) => path.dirname(file)))];
    const parents = new Set<string>(["/"]);
    for (const folder of folders) {
      for (let parent = path.dirname(folder); parent !== "/"; parent = path.dirname(parent)) {
        parents.add(parent);
      }
    }
    const writable = ["(", "!", "-uid", "0", "-o", "-perm", "/002"];
    writable.push("-o", "(", "-perm", "/020", "-gid", "+999", ")", ")");
    const search = (roots: ReadonlyArray<string>, depth: ReadonlyArray<string>) =>
      run("check who can change t3", "find", [
        ...roots,
        ...depth,
        "!",
        "-type",
        "l",
        ...writable,
        "-print",
        "-quit",
      ]);
    const found =
      (yield* search([...parents], ["-maxdepth", "0"])).trim() ||
      (yield* search(folders, [])).trim();
    if (found !== "") return yield* new TeamProgramWritableError({ path: found });
  });

  const requireProtectedPorts = Effect.fn("TeamHost.requireProtectedPorts")(function* () {
    const start = yield* attempt(
      "read the protected port range",
      fs.readFileString(UNPRIVILEGED_PORT_FILE),
    );
    if (Number(start.trim()) <= LAST_PORT) return yield* new TeamPortsUnprotectedError({});
  });

  const requireClosedCaddyAdmin = http.get(CADDY_DEFAULT_ADMIN_URL).pipe(
    Effect.timeout("5 seconds"),
    Effect.exit,
    Effect.flatMap((exit) =>
      Exit.isSuccess(exit) ? Effect.fail(new TeamCaddyAdminOpenError({})) : Effect.void,
    ),
  );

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

  const writeRoutes = Effect.fn("TeamHost.writeRoutes")(function* (team: TeamFile) {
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
  });

  const publishRoutes = Effect.fn("TeamHost.publishRoutes")(function* (team: TeamFile) {
    yield* writeRoutes(team);
    yield* run("reload Caddy", "systemctl", ["reload-or-restart", "caddy"]);
  });

  const accountExists = (name: string) =>
    attempt(
      "look up the Linux account",
      runner.run({ command: "getent", args: ["passwd", name], timeout: "10 seconds" }),
    ).pipe(Effect.map((result) => result.code === 0));

  const ensureAccount = Effect.fn("TeamHost.ensureAccount")(function* (name: string) {
    const restored = yield* accountExists(name);
    if (restored) {
      const groups = yield* run("read the account's groups", "id", ["-nG", name]);
      if (!groups.trim().split(/\s+/).includes(MEMBER_GROUP)) {
        return yield* new TeamAccountTakenError({ member: name });
      }
      yield* run("open the Linux account", "usermod", ["--expiredate", "", name]);
    } else {
      yield* run("create the team group", "groupadd", ["--force", MEMBER_GROUP]);
      yield* run("create the Linux account", "useradd", [
        "--create-home",
        "--shell",
        "/bin/bash",
        "--groups",
        MEMBER_GROUP,
        name,
      ]);
    }
    yield* run("close the home folder to others", "chmod", ["700", yield* memberHome(name)]);
    return restored;
  });

  const closeAccount = Effect.fn("TeamHost.closeAccount")(function* (name: string) {
    yield* run("close the Linux account", "usermod", ["--expiredate", "1", name]);
    yield* attemptRun("end the member's sessions", "loginctl", ["disable-linger", name]);
    yield* attemptRun("end the member's sessions", "loginctl", ["terminate-user", name]);
    yield* attemptRun("end the member's processes", "pkill", ["-KILL", "-u", name]).pipe(
      Effect.repeat({
        schedule: Schedule.spaced("200 millis"),
        while: (found) => found,
        times: 20,
      }),
    );
  });

  const memberHome = Effect.fn("TeamHost.memberHome")(function* (name: string) {
    const account = yield* run("look up the Linux account", "getent", ["passwd", name]);
    const home = account.trim().split(":")[5];
    return home ?? (yield* new TeamStepError({ step: "find the home folder" }));
  });

  const runAs = Effect.fn("TeamHost.runAs")(function* (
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

  const openSpaceTo = Effect.fn("TeamHost.openSpaceTo")(function* (name: string) {
    const step = "give the member the team space";
    const invite = yield* runAs(step, SPACE_ACCOUNT, [
      "team",
      "space",
      "invite",
      name,
      "--data",
      SPACE_DIR,
      "--url",
      SPACE_URL,
    ]);
    const file = spaceInvitePath(name);
    yield* attempt(
      step,
      fs
        .makeDirectory(SPACE_INVITES_DIR, { recursive: true })
        .pipe(
          Effect.andThen(fs.remove(file, { force: true })),
          Effect.andThen(fs.writeFileString(file, invite, { mode: 0o400 })),
        ),
    );
    yield* run(step, "chown", [name, file]);
  });

  const closeSpaceTo = Effect.fn("TeamHost.closeSpaceTo")(function* (name: string) {
    const step = "close the team space to the member";
    yield* runAs(step, SPACE_ACCOUNT, ["team", "space", "revoke", name, "--data", SPACE_DIR]);
    yield* attempt(step, fs.remove(spaceInvitePath(name), { force: true }));
  });

  const startSpace = Effect.fn("TeamHost.startSpace")(function* () {
    if (!(yield* accountExists(SPACE_ACCOUNT))) {
      yield* run("create the team space account", "useradd", [
        "--system",
        "--home-dir",
        SPACE_DIR,
        "--create-home",
        "--shell",
        "/usr/sbin/nologin",
        SPACE_ACCOUNT,
      ]);
    }
    yield* run("close the team space folder to others", "chmod", ["700", SPACE_DIR]);
    yield* attempt(
      "write the team space service",
      Effect.flatMap(program, (words) =>
        fs.writeFileString(systemdPath(SPACE_UNIT), renderSpaceUnit(words)),
      ),
    );
    yield* run("load the team space service", "systemctl", ["daemon-reload"]);
    yield* run("start the team space", "systemctl", ["enable", SPACE_UNIT]);
    yield* run("start the team space", "systemctl", ["restart", SPACE_UNIT]);
    yield* attempt(
      "reach the team space",
      http
        .get(SPACE_URL)
        .pipe(Effect.retry({ schedule: Schedule.spaced("500 millis"), times: 60 })),
    );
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
    const output = yield* runAs("create the invite", name, [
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
    return { name, restored: false, ...link } satisfies TeamInvite;
  });

  const answers = (command: string, args: ReadonlyArray<string>, expected: string) =>
    runner.run({ command, args, cwd: "/", timeout: "10 seconds", env: { PATH: MEMBER_PATH } }).pipe(
      Effect.map((result) => result.code === 0 && result.stdout.includes(expected)),
      Effect.orElseSucceed(() => false),
    );

  const gitHubReady = Effect.all([
    answers("git", ["--version"], "git version"),
    answers("gh", ["auth", "status", "--help"], "--json"),
  ]).pipe(Effect.map((ready) => ready.every(Boolean)));

  const writeMemberUnits = Effect.fn("TeamHost.writeMemberUnits")(function* (member: TeamMember) {
    const unit = renderMemberUnit(member, yield* program);
    yield* attempt(
      "write the service",
      Effect.all([
        fs.writeFileString(systemdPath(memberUnit(member.name)), unit),
        fs.writeFileString(systemdPath(memberSocket(member.name)), renderMemberSocket(member)),
      ]),
    );
    yield* run("load the service", "systemctl", ["daemon-reload"]);
  });

  const connectMember = Effect.fn("TeamHost.connectMember")(function* (member: TeamMember) {
    yield* openSpaceTo(member.name);
    yield* writeMemberUnits(member);
    yield* run("restart the service", "systemctl", ["restart", memberUnit(member.name)]);
  });

  const init = Effect.fn("TeamHost.init")(function* (domain: string) {
    yield* requireRoot;
    if (!(yield* attempt("read the Caddyfile", fs.exists(CADDY_FILE)))) {
      return yield* new TeamCaddyMissingError({});
    }
    yield* requireTrustedProgram();
    yield* requireProtectedPorts();
    const team = { domain, members: (yield* readTeam())?.members ?? [] };
    yield* saveTeam(team);
    yield* writeRoutes(team);
    yield* attempt(
      "write the Caddyfile",
      fs.makeDirectory(CADDY_DROP_IN_DIR, { recursive: true }).pipe(
        Effect.andThen(
          fs.writeFileString(`${CADDY_DROP_IN_DIR}/t3code-team.conf`, renderCaddyDropIn),
        ),
        Effect.andThen(fs.readFileString(CADDY_FILE)),
        Effect.flatMap((caddyfile) =>
          fs.writeFileString(CADDY_FILE, withTeamCaddyOptions(caddyfile)),
        ),
      ),
    );
    yield* run("load the Caddy service", "systemctl", ["daemon-reload"]);
    yield* run("restart Caddy", "systemctl", ["restart", "caddy"]);
    yield* requireClosedCaddyAdmin;
    yield* startSpace();
    yield* Effect.forEach(team.members, connectMember, { discard: true });
    return { gitHubReady: yield* gitHubReady };
  });

  const deleteService = Effect.fn("TeamHost.deleteService")(function* (name: string) {
    if (yield* attempt("find the service", fs.exists(systemdPath(memberUnit(name))))) {
      yield* run("stop the service", "systemctl", [
        "disable",
        "--now",
        memberSocket(name),
        memberUnit(name),
      ]);
    }
    yield* attempt(
      "delete the service",
      Effect.all([
        fs.remove(systemdPath(memberUnit(name)), { force: true }),
        fs.remove(systemdPath(memberSocket(name)), { force: true }),
      ]),
    );
    yield* run("unload the service", "systemctl", ["daemon-reload"]);
  });

  const deleteRoute = (name: string) =>
    attempt("delete the Caddy route", fs.remove(memberRoutePath(name), { force: true }));

  const add = Effect.fn("TeamHost.add")(function* (name: string) {
    const team = yield* requireTeam();
    if (team.members.some((member) => member.name === name)) {
      return yield* new TeamMemberExistsError({ member: name });
    }
    yield* requireTrustedProgram();
    yield* requireProtectedPorts();
    yield* requireClosedCaddyAdmin;
    const restored = yield* ensureAccount(name);
    yield* runAs("name the member's environment", name, ["environment", "name", name]);
    const member = { name, port: yield* pickPort(team) };
    const next = { ...team, members: [...team.members, member] };
    return yield* Effect.gen(function* () {
      yield* openSpaceTo(name);
      yield* writeMemberUnits(member);
      yield* run("start the service", "systemctl", [
        "enable",
        "--now",
        memberSocket(name),
        memberUnit(name),
      ]);
      yield* awaitServer(member);
      yield* publishRoutes(next);
      const link = yield* createInvite(next, name);
      yield* saveTeam(next);
      return { ...link, restored };
    }).pipe(
      Effect.onError(() =>
        Effect.all([deleteRoute(name), deleteService(name), closeSpaceTo(name)], {
          mode: "result",
        }),
      ),
    );
  });

  const invite = Effect.fn("TeamHost.invite")(function* (name: string) {
    return yield* createInvite(yield* requireMember(name), name);
  });

  const remove = Effect.fn("TeamHost.remove")(function* (name: string) {
    const team = yield* requireMember(name);
    const next = { ...team, members: team.members.filter((member) => member.name !== name) };
    yield* deleteRoute(name);
    yield* publishRoutes(next);
    yield* deleteService(name);
    yield* closeSpaceTo(name);
    yield* closeAccount(name);
    yield* saveTeam(next);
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
