import { TEAM_ENTRY_FILES_MAX, TEAM_FILE_BYTES_MAX } from "@t3tools/contracts/teamSpace";
import { useGT, useMessages } from "gt-react";
import type { ClipboardEvent, DragEvent } from "react";

import { compressImageToByteLimit } from "../../lib/imageCompression";
import { randomUUID } from "../../lib/utils";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { useTeamContext } from "./teamContext";
import { changeTeamDraft, readTeamDraft } from "./teamDraftStore";
import { teamFailure } from "./teamErrors";

const withinLimit = async (file: File) => {
  if (file.type.startsWith("image/")) {
    const compressed = await compressImageToByteLimit(file, TEAM_FILE_BYTES_MAX);
    if (compressed.ok) return compressed.file;
  }
  return file.size > 0 && file.size <= TEAM_FILE_BYTES_MAX ? file : null;
};

export function useTeamAttachments(key: string) {
  const gt = useGT();
  const m = useMessages();
  const { environmentId, canWrite } = useTeamContext();
  const upload = useAtomCommand(serverEnvironment.uploadTeamFile);

  const drop = (fileKey: string, error: string | null) =>
    changeTeamDraft(key, ({ files }) => ({
      files: files.filter((file) => file.key !== fileKey),
      ...(error === null ? {} : { error }),
    }));

  const attachOne = async (file: File) => {
    const fileKey = randomUUID();
    changeTeamDraft(key, ({ files }) => ({
      files: [...files, { key: fileKey, name: file.name, uploaded: null }],
      error: null,
    }));
    const ready = await withinLimit(file);
    if (ready === null) {
      drop(fileKey, gt`${{ name: file.name }} is empty or over the 8 MB limit.`);
      return;
    }
    const result = await upload({
      environmentId,
      input: {
        name: ready.name,
        mimeType: ready.type || "application/octet-stream",
        content: new Uint8Array(await ready.arrayBuffer()),
      },
    });
    if (result._tag !== "Success") {
      drop(fileKey, teamFailure(result, m));
      return;
    }
    changeTeamDraft(key, ({ files }) => ({
      files: files.map((known) =>
        known.key === fileKey ? { ...known, uploaded: result.value } : known,
      ),
    }));
  };

  const attach = (chosen: ReadonlyArray<File>) => {
    if (!canWrite || chosen.length === 0) return;
    const room = TEAM_ENTRY_FILES_MAX - readTeamDraft(key).files.length;
    for (const file of chosen.slice(0, room)) void attachOne(file);
    if (chosen.length > room) {
      changeTeamDraft(key, () => ({
        error: gt`Attach up to ${{ max: TEAM_ENTRY_FILES_MAX }} files at a time.`,
      }));
    }
  };

  return {
    attach,
    remove: (fileKey: string) => drop(fileKey, null),
    onPaste: (event: ClipboardEvent) => {
      const files = Array.from(event.clipboardData.files);
      if (files.length === 0) return;
      event.preventDefault();
      attach(files);
    },
    onDragOver: (event: DragEvent) => {
      if (event.dataTransfer.types.includes("Files")) event.preventDefault();
    },
    onDrop: (event: DragEvent) => {
      const files = Array.from(event.dataTransfer.files);
      if (files.length === 0) return;
      event.preventDefault();
      attach(files);
    },
  };
}
