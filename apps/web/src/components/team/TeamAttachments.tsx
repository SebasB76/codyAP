import { useGT } from "gt-react";
import { FileIcon, PaperclipIcon, XIcon } from "lucide-react";
import { useRef } from "react";

import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import type { TeamDraftFile } from "./teamDraftStore";

export function TeamAttachButton({
  disabled,
  onAttach,
}: {
  readonly disabled: boolean;
  readonly onAttach: (files: ReadonlyArray<File>) => void;
}) {
  const gt = useGT();
  const picker = useRef<HTMLInputElement | null>(null);
  const label = gt`Attach photos or files`;
  return (
    <>
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        tabIndex={-1}
        aria-hidden
        onChange={(event) => {
          onAttach(Array.from(event.target.files ?? []));
          event.target.value = "";
        }}
      />
      <SharedTooltipTrigger
        render={
          <Button
            size="icon-sm"
            variant="ghost-muted"
            aria-label={label}
            disabled={disabled}
            onClick={() => picker.current?.click()}
          />
        }
        label={label}
      >
        <PaperclipIcon />
      </SharedTooltipTrigger>
    </>
  );
}

export function TeamDraftFiles({
  files,
  onRemove,
}: {
  readonly files: ReadonlyArray<TeamDraftFile>;
  readonly onRemove: (key: string) => void;
}) {
  const gt = useGT();
  if (files.length === 0) return null;
  return (
    <ul aria-label={gt`Attached files`} className="flex flex-wrap gap-1.5 px-3 pt-3">
      {files.map(({ key, name, uploaded }) => (
        <li
          key={key}
          className="flex h-8 max-w-56 items-center gap-1.5 rounded-(--control-radius) border bg-background ps-2 text-xs"
        >
          {uploaded === null ? (
            <Spinner />
          ) : (
            <FileIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span dir="auto" className="truncate">
            {name}
          </span>
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt`Remove ${{ name }}`}
            onClick={() => onRemove(key)}
          >
            <XIcon />
          </Button>
        </li>
      ))}
    </ul>
  );
}
