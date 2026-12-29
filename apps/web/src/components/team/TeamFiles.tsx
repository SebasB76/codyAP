import type { TeamFile } from "@t3tools/contracts/teamSpace";
import { T, useGT, useMessages } from "gt-react";
import { DownloadIcon, FileIcon } from "lucide-react";
import { useState } from "react";

import { formatBytes } from "../../lib/formatBytes";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { ExpandedImageDialog } from "../chat/ExpandedImageDialog";
import type { ExpandedImagePreview } from "../chat/ExpandedImagePreview";
import { Skeleton } from "../ui/skeleton";
import { Spinner } from "../ui/spinner";
import { useTeamContext } from "./teamContext";
import { reportFailure } from "./TeamEntryMenu";
import { teamFailure } from "./teamErrors";

const SHOWN_AS_IMAGE = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
]);

const blobUrl = (content: Uint8Array, mimeType: string) =>
  URL.createObjectURL(new Blob([new Uint8Array(content)], { type: mimeType }));

function TeamImage({ file }: { readonly file: TeamFile }) {
  const { environmentId } = useTeamContext();
  const { data, error } = useEnvironmentQuery(
    serverEnvironment.teamFile({ environmentId, input: { id: file.id } }),
  );
  const [preview, setPreview] = useState<ExpandedImagePreview | null>(null);
  if (error !== null) {
    return (
      <p className="text-xs text-muted-foreground">
        <T>This photo could not be loaded.</T>
      </p>
    );
  }
  if (data === null) return <Skeleton className="h-40 w-56" />;
  const { content } = data;
  const show = (image: HTMLImageElement | null) => {
    if (image === null) return;
    const url = blobUrl(content, file.mimeType);
    image.src = url;
    return () => URL.revokeObjectURL(url);
  };
  const open = () =>
    setPreview({
      images: [
        {
          src: blobUrl(content, file.mimeType),
          name: file.name,
          mimeType: file.mimeType,
          ownsSrc: true,
        },
      ],
      index: 0,
    });
  return (
    <>
      <button
        type="button"
        onClick={open}
        className="block max-w-full cursor-zoom-in overflow-hidden rounded-lg border outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <img ref={show} alt={file.name} className="block max-h-72 max-w-full object-contain" />
      </button>
      {preview === null ? null : (
        <ExpandedImageDialog preview={preview} onClose={() => setPreview(null)} />
      )}
    </>
  );
}

const saveToDisk = (content: Uint8Array, { name, mimeType }: TeamFile) => {
  const url = blobUrl(content, mimeType);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
};

function TeamDownload({ file }: { readonly file: TeamFile }) {
  const gt = useGT();
  const m = useMessages();
  const { environmentId } = useTeamContext();
  const download = useAtomCommand(serverEnvironment.downloadTeamFile);
  const [loading, setLoading] = useState(false);
  return (
    <button
      type="button"
      disabled={loading}
      aria-label={gt`Download ${{ name: file.name }}`}
      onClick={async () => {
        setLoading(true);
        const result = await download({ environmentId, input: { id: file.id } });
        setLoading(false);
        if (result._tag === "Success") saveToDisk(result.value.content, file);
        else reportFailure(gt`Could not download the file`, teamFailure(result, m));
      }}
      className="flex min-h-11 max-w-full cursor-pointer items-center gap-2.5 rounded-lg border bg-card px-3 py-2 text-start text-sm outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-64"
    >
      <FileIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0">
        <span dir="auto" className="block truncate font-medium">
          {file.name}
        </span>
        <span className="block text-xs text-muted-foreground">{formatBytes(file.size)}</span>
      </span>
      {loading ? (
        <Spinner />
      ) : (
        <DownloadIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      )}
    </button>
  );
}

export function TeamFiles({ files }: { readonly files: ReadonlyArray<TeamFile> }) {
  if (files.length === 0) return null;
  return (
    <ul className="mt-1.5 flex flex-wrap items-start gap-2">
      {files.map((file) => (
        <li key={file.id} className="max-w-full">
          {SHOWN_AS_IMAGE.has(file.mimeType) ? (
            <TeamImage file={file} />
          ) : (
            <TeamDownload file={file} />
          )}
        </li>
      ))}
    </ul>
  );
}
