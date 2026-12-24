import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import * as ServerConfig from "../config.ts";

export const TEAM_SPACE_FILE_VARIABLE = "T3CODE_TEAM_SPACE_FILE";
const TEAM_SPACE_FILE = "team-space.json";

export const teamSpaceFile = Effect.gen(function* () {
  const path = yield* Path.Path;
  const environment = yield* HostProcess.Environment;
  const { baseDir } = yield* ServerConfig.ServerConfig;
  return environment[TEAM_SPACE_FILE_VARIABLE] ?? path.join(baseDir, TEAM_SPACE_FILE);
});

export const joinedTeamSpace = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  return yield* fs.exists(yield* teamSpaceFile);
}).pipe(Effect.orElseSucceed(() => false));
