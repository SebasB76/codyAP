import type { TeamEntry } from "@t3tools/contracts/teamSpace";
import { T, useGT } from "gt-react";
import { BrainIcon, SignpostIcon, TargetIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "../../lib/utils";
import ChatMarkdown from "../ChatMarkdown";
import { Checkbox } from "../ui/checkbox";
import type { TeamTimelineRow } from "./team.logic";
import { TeamApprovalCard } from "./TeamApprovalCard";
import { TeamAuthorAvatar, TeamAuthorName } from "./TeamAuthor";
import { useTeamContext } from "./teamContext";
import { TeamEntryMenu, useTeamEntryActions } from "./TeamEntryMenu";
import { TeamFiles } from "./TeamFiles";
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
  return (
    <EntryLine
      entry={entry}
      focused={focused}
      gutter={startsGroup ? <TeamAuthorAvatar entry={entry} /> : null}
    >
      {startsGroup ? (
        <p className="flex min-w-0 items-baseline gap-2 text-sm">
          <span dir="auto" className="truncate font-semibold">
            <TeamAuthorName entry={entry} />
          </span>
          <TeamTime at={entry.createdAt} />
        </p>
      ) : null}
      <ChatMarkdown text={entry.text} cwd={undefined} lineBreaks />
      <TeamFiles files={entry.files} />
    </EntryLine>
  );
}

function NoteIcon({ kind }: { readonly kind: TeamEntry["kind"] }) {
  const Icon = kind === "goal" ? TargetIcon : kind === "memory" ? BrainIcon : SignpostIcon;
  return <Icon aria-hidden className="size-4" />;
}

function NoteLabel({
  kind,
  closed,
}: {
  readonly kind: TeamEntry["kind"];
  readonly closed: boolean;
}) {
  switch (kind) {
    case "task":
      return closed ? (
        <T context="label of a finished task">Task done</T>
      ) : (
        <T context="label of a to-do item">Task</T>
      );
    case "goal":
      return closed ? (
        <T context="label of a goal the team reached">Goal reached</T>
      ) : (
        <T context="label of a goal the team works toward">Goal</T>
      );
    case "memory":
      return closed ? (
        <T context="label of something a specialist no longer has to remember">Forgotten</T>
      ) : (
        <T context="label of something a specialist will remember next time">Will remember</T>
      );
    default:
      return closed ? (
        <T context="label of a team decision that was dropped">Decision, no longer applies</T>
      ) : (
        <T context="label of a team decision">Decision</T>
      );
  }
}

function NoteLine({ entry, focused }: { readonly entry: TeamEntry; readonly focused: boolean }) {
  const gt = useGT();
  const { canWrite } = useTeamContext();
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
            <NoteIcon kind={entry.kind} />
          </span>
        )
      }
    >
      <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
        <span className={cn("font-semibold", !closed && !task && "text-primary")}>
          <NoteLabel kind={entry.kind} closed={closed} />
        </span>
        <span dir="auto" className="min-w-0 truncate">
          <TeamAuthorName entry={entry} />
        </span>
        <TeamTime at={entry.createdAt} />
      </p>
      <div className={cn("font-medium", closed && "line-through opacity-60")}>
        <ChatMarkdown text={entry.text} cwd={undefined} lineBreaks />
      </div>
      <TeamFiles files={entry.files} />
    </EntryLine>
  );
}

function CardLine({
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
      {entry.kind === "approval" ? (
        <TeamApprovalCard entry={entry} />
      ) : (
        <TeamWorkCard entry={entry} onExpand={onExpand} />
      )}
    </div>
  );
}

const isCard = ({ kind }: TeamEntry) => kind === "work" || kind === "approval";

export function TeamEntryRow({
  row,
  focusId,
  onExpand,
}: {
  readonly row: TeamTimelineRow;
  readonly focusId: string | undefined;
  readonly onExpand: () => void;
}) {
  const { entry, under, startsGroup } = row;
  const focused = entry.id === focusId;
  return (
    <li className={cn(startsGroup && "mt-2")}>
      {isCard(entry) ? (
        <CardLine entry={entry} focused={focused} onExpand={onExpand} />
      ) : entry.kind === "message" ? (
        <MessageLine entry={entry} startsGroup={startsGroup} focused={focused} />
      ) : (
        <NoteLine entry={entry} focused={focused} />
      )}
      {under.map((nested) =>
        isCard(nested) ? (
          <CardLine
            key={nested.id}
            entry={nested}
            focused={nested.id === focusId}
            onExpand={onExpand}
          />
        ) : (
          <div key={nested.id} className="sm:ps-10">
            <NoteLine entry={nested} focused={nested.id === focusId} />
          </div>
        ),
      )}
    </li>
  );
}
