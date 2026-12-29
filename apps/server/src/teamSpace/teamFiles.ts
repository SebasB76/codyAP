import type { TeamFile, TeamFileId } from "@t3tools/contracts/teamSpace";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import * as ServerConfig from "../config.ts";
import * as TeamSpace from "./TeamSpace.ts";
import { refuse } from "./teamSpaceFailures.ts";

const FOLDER = "team-files";
const UNUSABLE_NAMES = new Set(["", ".", ".."]);

export const saveTeamFile = Effect.fn("teamFiles.saveTeamFile")(function* (id: TeamFileId) {
  const team = yield* TeamSpace.TeamSpace;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { stateDir } = yield* ServerConfig.ServerConfig;
  const { file, content } = yield* team.download(id);
  const folder = path.join(stateDir, FOLDER, path.basename(file.id));
  const name = path.basename(file.name.replaceAll("\\", "/")).replaceAll(/\p{Cc}/gu, "");
  const target = path.join(folder, UNUSABLE_NAMES.has(name) ? "file" : name);
  return yield* fs.makeDirectory(folder, { recursive: true, mode: 0o700 }).pipe(
    Effect.andThen(fs.writeFile(target, content, { mode: 0o600 })),
    Effect.as(target),
    Effect.mapError(() => refuse("internal", "Could not save that file on this server.")),
  );
});

export const withTeamFiles = Effect.fn("teamFiles.withTeamFiles")(function* (
  text: string,
  files: ReadonlyArray<Pick<TeamFile, "id">>,
) {
  if (files.length === 0) return text;
  const paths = yield* Effect.forEach(files, ({ id }) => saveTeamFile(id), { concurrency: 3 });
  return `${text}\n\nAttached files:\n${paths.map((file) => `- ${file}`).join("\n")}`;
});
