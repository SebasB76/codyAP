import {
  SourceControlProviderKind,
  SourceControlSignInError,
  type SourceControlSignInFailure,
  type SourceControlSignInPrompt,
  type SourceControlSignInResult,
} from "@t3tools/contracts/sourceControl";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as SourceControlHost from "@t3tools/source-control-core/server/SourceControlHost";
import { firstSafeAuthLine } from "@t3tools/source-control-core/server/discovery";
import type { SourceControlSignIn } from "@t3tools/source-control-core/server/driver";
import * as Clock from "effect/Clock";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import * as GitHubCredentials from "./GitHubCredentials.ts";
import { makeGhProcess } from "./gitHubCliProcess.ts";

const KIND = SourceControlProviderKind.make("github");
const GITHUB_CODE_LIFETIME = Duration.minutes(15);
const PROMPT_TIMEOUT = Duration.seconds(30);
const DEVICE_CODE = /\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/;
const DEVICE_URL = /https:\/\/\S+\/login\/device\b/;

const Viewer = Schema.Struct({
  login: Schema.String,
  id: Schema.Number,
  name: Schema.NullOr(Schema.String),
});
const decodeViewer = Schema.decodeEffect(Schema.fromJsonString(Viewer));

interface PendingSignIn {
  readonly result: Deferred.Deferred<SourceControlSignInResult, SourceControlSignInError>;
  readonly fiber: Fiber.Fiber<void>;
}

const signInError = (
  host: string,
  reason: SourceControlSignInFailure,
  detail: string,
  cause?: unknown,
) =>
  new SourceControlSignInError({
    provider: KIND,
    host,
    reason,
    detail,
    ...(cause === undefined ? {} : { cause }),
  });

const refusal = (host: string, stderr: string) =>
  stderr.includes("access_denied")
    ? signInError(host, "denied", "The sign-in was cancelled on GitHub.")
    : /expired_token|context deadline exceeded/.test(stderr)
      ? signInError(host, "expired", "The sign-in code expired. Start again.")
      : signInError(
          host,
          "failed",
          firstSafeAuthLine(stderr.trim().split("\n").at(-1) ?? "") ??
            "GitHub refused the sign-in.",
        );

export const make = Effect.gen(function* () {
  const { git } = yield* SourceControlHost.SourceControlHost;
  const process = yield* makeGhProcess;
  const credentials = yield* GitHubCredentials.GitHubCredentials;
  const cwd = yield* HostProcess.WorkingDirectory;
  const scope = yield* Effect.scope;
  const pending = yield* Ref.make<ReadonlyMap<string, PendingSignIn>>(new Map());
  const starting = yield* Semaphore.make(1);

  const gh = (
    operation: string,
    args: ReadonlyArray<string>,
    options: Partial<SourceControlHost.SourceControlProcessInput> = {},
  ) =>
    process.run({
      operation: `GitHubCliSignIn.${operation}`,
      command: "gh",
      args,
      cwd,
      env: { GH_DEBUG: "", GH_PROMPT_DISABLED: "1", NO_COLOR: "1", CLICOLOR_FORCE: "0" },
      timeoutMs: 30_000,
      ...options,
    });

  const identityDependsOnFolder = git
    .execute({
      operation: "GitHubCliSignIn.conditionalIncludes",
      cwd,
      args: ["config", "--global", "--get-regexp", "^includeif\\."],
    })
    .pipe(
      Effect.map((output) => output.stdout.trim() !== ""),
      Effect.orElseSucceed(() => false),
    );

  const setGlobalIfUnset = Effect.fn("GitHubCliSignIn.setGlobalIfUnset")(function* (
    key: string,
    value: string,
  ) {
    if ((yield* git.readConfigValue(cwd, key)) !== null) return;
    yield* git.execute({
      operation: "GitHubCliSignIn.identity",
      cwd,
      args: ["config", "--global", key, value],
    });
  });

  const prepareGit = Effect.fn("GitHubCliSignIn.prepareGit")(
    function* (host: string) {
      yield* gh("setupGit", ["auth", "setup-git", "--hostname", host]);
      const viewer = yield* gh("viewer", ["api", "--hostname", host, "user"]).pipe(
        Effect.flatMap((output) => decodeViewer(output.stdout)),
      );
      if (!(yield* identityDependsOnFolder)) {
        yield* setGlobalIfUnset("user.name", viewer.name?.trim() || viewer.login);
        yield* setGlobalIfUnset("user.email", `${viewer.id}+${viewer.login}@users.noreply.${host}`);
      }
      return { account: viewer.login } satisfies SourceControlSignInResult;
    },
    (effect, host) =>
      Effect.mapError(effect, (cause) =>
        signInError(host, "failed", "Signed in to GitHub, but Git could not be set up.", cause),
      ),
  );

  const login = Effect.fn("GitHubCliSignIn.login")(function* (
    host: string,
    prompt: Deferred.Deferred<{ readonly userCode: string; readonly verificationUri: string }>,
  ) {
    const decoder = new TextDecoder();
    let shown = "";
    const output = yield* gh(
      "login",
      [
        "auth",
        "login",
        "--hostname",
        host,
        "--git-protocol",
        "https",
        "--scopes",
        "workflow",
        "--web",
      ],
      {
        timeoutMs: Duration.toMillis(GITHUB_CODE_LIFETIME),
        allowNonZeroExit: true,
        onStderrChunk: (chunk) => {
          shown += decoder.decode(chunk, { stream: true });
          const userCode = DEVICE_CODE.exec(shown)?.[0];
          const verificationUri = DEVICE_URL.exec(shown)?.[0];
          if (userCode === undefined || verificationUri === undefined) return;
          Deferred.doneUnsafe(prompt, Effect.succeed({ userCode, verificationUri }));
        },
      },
    ).pipe(
      Effect.mapError((cause) =>
        cause._tag === "VcsProcessTimeoutError"
          ? signInError(host, "expired", "The sign-in code expired. Start again.", cause)
          : signInError(host, "failed", "The server could not run the GitHub CLI.", cause),
      ),
    );
    if (output.exitCode !== 0) return yield* refusal(host, output.stderr);
    yield* credentials.invalidate(host);
    return yield* prepareGit(host);
  });

  const cancel: SourceControlSignIn["cancel"] = Effect.fn("GitHubCliSignIn.cancel")(
    function* (host) {
      const current = (yield* Ref.get(pending)).get(host);
      if (current === undefined) return;
      yield* Deferred.fail(
        current.result,
        signInError(host, "cancelled", "The sign-in was cancelled."),
      );
      yield* Fiber.interrupt(current.fiber);
    },
  );

  const replacePending = Effect.fn("GitHubCliSignIn.replacePending")(function* (host: string) {
    yield* cancel(host);
    const prompt = yield* Deferred.make<{
      readonly userCode: string;
      readonly verificationUri: string;
    }>();
    const result = yield* Deferred.make<SourceControlSignInResult, SourceControlSignInError>();
    const fiber = yield* login(host, prompt).pipe(
      Effect.exit,
      Effect.flatMap((exit) => Deferred.done(result, exit)),
      Effect.asVoid,
      Effect.forkIn(scope),
    );
    yield* Ref.update(pending, (current) => new Map(current).set(host, { result, fiber }));
    return { prompt, result };
  });

  const start: SourceControlSignIn["start"] = Effect.fn("GitHubCliSignIn.start")(function* (host) {
    const expiresAt = (yield* Clock.currentTimeMillis) + Duration.toMillis(GITHUB_CODE_LIFETIME);
    const { prompt, result } = yield* starting.withPermits(1)(replacePending(host));
    const shown = yield* Effect.raceFirst(
      Deferred.await(prompt),
      Deferred.await(result).pipe(
        Effect.andThen(
          signInError(host, "failed", "GitHub signed in without showing a code. Start again."),
        ),
      ),
    ).pipe(
      Effect.timeoutOrElse({
        duration: PROMPT_TIMEOUT,
        orElse: () =>
          cancel(host).pipe(
            Effect.andThen(signInError(host, "failed", "GitHub did not send a code. Try again.")),
          ),
      }),
    );
    return { ...shown, expiresAt } satisfies SourceControlSignInPrompt;
  });

  const wait: SourceControlSignIn["wait"] = Effect.fn("GitHubCliSignIn.wait")(function* (host) {
    const current = (yield* Ref.get(pending)).get(host);
    if (current === undefined) {
      return yield* signInError(host, "not-started", "No sign-in is in progress. Start again.");
    }
    return yield* Deferred.await(current.result);
  });

  return {
    start,
    wait,
    cancel,
    access: () => Effect.succeed("signed-out" as const),
  } satisfies SourceControlSignIn;
});
