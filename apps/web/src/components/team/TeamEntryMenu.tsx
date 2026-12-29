import type { TeamEntry } from "@t3tools/contracts/teamSpace";
import { T, useGT, useMessages } from "gt-react";
import { CheckIcon, EllipsisIcon, RotateCcwIcon, Trash2Icon } from "lucide-react";

import { cn } from "../../lib/utils";
import { readLocalApi } from "../../localApi";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { useTeamContext } from "./teamContext";
import { teamFailure } from "./teamErrors";

export const reportFailure = (title: string, description: string | null) => {
  if (description === null) return;
  toastManager.add(stackedThreadToast({ type: "error", title, description }));
};

export function useTeamEntryActions(entry: TeamEntry) {
  const { environmentId } = useTeamContext();
  const gt = useGT();
  const m = useMessages();
  const updateEntry = useAtomCommand(serverEnvironment.updateTeamEntry);
  const removeEntry = useAtomCommand(serverEnvironment.removeTeamEntry);
  return {
    setOpen: async (open: boolean) => {
      const result = await updateEntry({
        environmentId,
        input: { id: entry.id, status: open ? "open" : "closed" },
      });
      reportFailure(gt`Could not save the change`, teamFailure(result, m));
    },
    remove: async () => {
      const confirmed = await readLocalApi()?.dialogs.confirm(
        gt`Delete this for the whole team? It cannot be undone.`,
        { variant: "destructive" },
      );
      if (!confirmed) return;
      const result = await removeEntry({ environmentId, input: { id: entry.id } });
      reportFailure(gt`Could not delete it`, teamFailure(result, m));
    },
  };
}

export function TeamEntryMenu({
  entry,
  className,
}: {
  readonly entry: TeamEntry;
  readonly className?: string;
}) {
  const gt = useGT();
  const { me, canWrite } = useTeamContext();
  const { setOpen, remove } = useTeamEntryActions(entry);
  const open = entry.status === "open";
  const { kind } = entry;
  const finishes = kind === "task" || kind === "goal";
  const note = finishes || kind === "decision" || kind === "memory";
  const mine = entry.author.member === me && kind !== "approval";
  if (!canWrite || (!note && !mine)) return null;
  return (
    <div
      className={cn(
        "shrink-0 pointer-fine:opacity-0 group-hover/entry:opacity-100 focus-within:opacity-100 has-data-popup-open:opacity-100",
        className,
      )}
    >
      <Menu>
        <MenuTrigger
          render={
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt({ context: "button, opens the menu of a team message" })`More`}
            />
          }
        >
          <EllipsisIcon />
        </MenuTrigger>
        <MenuPopup align="end">
          {note ? (
            <MenuItem onClick={() => void setOpen(!open)}>
              {open ? <CheckIcon /> : <RotateCcwIcon />}
              {finishes ? (
                open ? (
                  <T context="menu action on a task">Mark as done</T>
                ) : (
                  <T context="menu action on a finished goal or task">Reopen</T>
                )
              ) : open ? (
                <T context="menu action on a team decision">No longer applies</T>
              ) : (
                <T context="menu action on a team decision that was dropped">Applies again</T>
              )}
            </MenuItem>
          ) : null}
          {mine ? (
            <MenuItem variant="destructive" onClick={() => void remove()}>
              <Trash2Icon />
              <T context="menu action on a team message">Delete</T>
            </MenuItem>
          ) : null}
        </MenuPopup>
      </Menu>
    </div>
  );
}
