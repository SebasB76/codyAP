import type { TeamEntry } from "@t3tools/contracts/teamSpace";
import { T, useGT, useMessages } from "gt-react";
import { SignpostIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "../../lib/utils";
import ChatMarkdown from "../ChatMarkdown";
import { Checkbox } from "../ui/checkbox";
import type { TeamTimelineRow } from "./team.logic";
import { teamAuthorName } from "./teamAgents";
import { TeamAuthorAvatar } from "./TeamAvatar";
import { useTeamContext } from "./teamContext";
import { TeamEntryMenu, useTeamEntryActions } from "./TeamEntryMenu";
import { TeamTime } from "./TeamTime";
import { TeamWorkCard } from "./TeamWorkCard";

const FOCUSED = "bg-warning/12 ring-1 ring-warning/40 ring-inset";

const revealRow = (element: HTMLElement | null) => {
  element?.scrollIntoView({ block: "center" });
};

function EntryLine({
  entry,
  gutter,
  focused,
  children,
}: {
  readonly entry: TeamEntry;
  readonly gutter: ReactNode;
  readonly focused: boolean;
  readonly children: ReactNode;
}) {
  return (
    <div
      ref={focused ? revealRow : undefined}
      className={cn(
        "group/entry flex gap-3 rounded-lg px-3 py-1 sm:hover:bg-accent/40",
        focused && FOCUSED,
      )}
    >
      <div className="flex w-7 shrink-0 justify-center pt-0.5">{gutter}</div>
      <div className="min-w-0 flex-1">{children}</div>
      <TeamEntryMenu entry={entry} />
    </div>
  );
}

function MessageLine({
  entry,
  startsGroup,
  focused,
}: {
  readonly entry: TeamEntry;
  readonly startsGroup: boolean;
  readonly focused: boolean;
}) {
  const m = useMessages();
  const { me } = useTeamContext();
  return (
    <EntryLine
      entry={entry}
      focused={focused}
      gutter={startsGroup ? <TeamAuthorAvatar author={entry.author} /> : null}
    >
      {startsGroup ? (
        <p className="flex min-w-0 items-baseline gap-2 text-sm">
          <span dir="auto" className="truncate font-semibold">
            {teamAuthorName(entry.author, me, m)}
          </span>
          <TeamTime at={entry.createdAt} />
        </p>
      ) : null}
      <ChatMarkdown text={entry.text} cwd={undefined} lineBreaks />
    </EntryLine>
  );
}

function NoteLine({ entry, focused }: { readonly entry: TeamEntry; readonly focused: boolean }) {
  const gt = useGT();
  const m = useMessages();
  const { me, canWrite } = useTeamContext();
  const { setOpen } = useTeamEntryActions(entry);
  const closed = entry.status === "closed";
  const task = entry.kind === "task";
  return (
    <EntryLine
      entry={entry}
      focused={focused}
      gutter={
        task ? (
          <span className="flex size-7 items-center justify-center">
            <Checkbox
              variant="contrast"
              checked={closed}
              disabled={!canWrite}
              aria-label={closed ? gt`Reopen task` : gt`Mark as done`}
              onCheckedChange={(checked) => void setOpen(!checked)}
            />
          </span>
        ) : (
          <span
            className={cn(
              "flex size-7 items-center justify-center rounded-md",
              closed ? "bg-muted text-muted-foreground" : "bg-primary/10 text-primary",
            )}
          >
            <SignpostIcon aria-hidden className="size-4" />
          </span>
        )
      }
    >
      <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
        <span className={cn("font-semibold", !closed && !task && "text-primary")}>
          {task ? (
            closed ? (
              <T context="label of a finished task">Task done</T>
            ) : (
              <T context="label of a to-do item">Task</T>
            )
          ) : closed ? (
            <T context="label of a team decision that was dropped">Decision, no longer applies</T>
          ) : (
            <T context="label of a team decision">Decision</T>
          )}
        </span>
        <span dir="auto" className="min-w-0 truncate">
          {teamAuthorName(entry.author, me, m)}
        </span>
        <TeamTime at={entry.createdAt} />
      </p>
      <div className={cn("font-medium", closed && "line-through opacity-60")}>
        <ChatMarkdown text={entry.text} cwd={undefined} lineBreaks />
      </div>
    </EntryLine>
  );
}

function WorkLine({
  entry,
  focused,
  onExpand,
}: {
  readonly entry: TeamEntry;
  readonly focused: boolean;
  readonly onExpand: () => void;
}) {
  return (
    <div
      ref={focused ? revealRow : undefined}
      className={cn("rounded-lg py-1 ps-3 pe-3 sm:ps-13", focused && FOCUSED)}
    >
      <TeamWorkCard entry={entry} onExpand={onExpand} />
    </div>
  );
}

export function TeamEntryRow({
  row,
  focusId,
  onExpand,
}: {
  readonly row: TeamTimelineRow;
  readonly focusId: string | undefined;
  readonly onExpand: () => void;
}) {
  const { entry, work, startsGroup } = row;
  const focused = entry.id === focusId;
  return (
    <li className={cn(startsGroup && "mt-2")}>
      {entry.kind === "work" ? (
        <WorkLine entry={entry} focused={focused} onExpand={onExpand} />
      ) : entry.kind === "message" ? (
        <MessageLine entry={entry} startsGroup={startsGroup} focused={focused} />
      ) : (
        <NoteLine entry={entry} focused={focused} />
      )}
      {work.map((answer) => (
        <WorkLine
          key={answer.id}
          entry={answer}
          focused={answer.id === focusId}
          onExpand={onExpand}
        />
      ))}
    </li>
  );
}
