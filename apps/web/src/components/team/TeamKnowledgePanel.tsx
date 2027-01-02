import type { TeamChannelId, TeamEntry, TeamPullRequest } from "@t3tools/contracts/teamSpace";
import { Link } from "@tanstack/react-router";
import { part, plural, T, useGT } from "gt-react";
import { AtSignIcon, BrainIcon, ChevronRightIcon, SignpostIcon, TargetIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "../../lib/utils";
import { textDirection } from "../../textDirection";
import { Checkbox } from "../ui/checkbox";
import { ScrollArea } from "../ui/scroll-area";
import { byNextStep, teamKnowledge } from "./team.logic";
import { TeamAuthorIcon, TeamAuthorName } from "./TeamAuthor";
import { useTeamContext } from "./teamContext";
import { CustomerRow } from "./TeamCustomers";
import { TeamEntryMenu, useTeamEntryActions } from "./TeamEntryMenu";
import { TeamPullRequestIcon } from "./TeamPullRequestLink";
import { TeamWorkStatus } from "./TeamWorkCard";

const ROW =
  "group/entry relative flex min-w-0 items-start gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-accent/40";
const ROW_TEXT =
  "line-clamp-3 w-full cursor-pointer rounded-sm text-start leading-5 wrap-anywhere outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

export function PanelSection({
  title,
  count,
  children,
}: {
  readonly title: ReactNode;
  readonly count: number;
  readonly children: ReactNode;
}) {
  return (
    <section className="pb-4">
      <h3 className="flex h-7 items-center gap-1.5 px-2 text-xs font-medium text-muted-foreground">
        {title}
        {count > 0 ? <span className="tabular-nums">{count}</span> : null}
      </h3>
      {children}
    </section>
  );
}

function EmptyHint({ children }: { readonly children: ReactNode }) {
  return <p className="px-2 text-xs text-muted-foreground">{children}</p>;
}

function Author({
  entry,
  place,
}: {
  readonly entry: TeamEntry;
  readonly place?: string | undefined;
}) {
  return (
    <span dir="auto" className="block truncate text-xs text-muted-foreground">
      {place === undefined ? null : `#${place} · `}
      <TeamAuthorName entry={entry} />
    </span>
  );
}

const NOTE_ICONS = {
  goal: TargetIcon,
  memory: BrainIcon,
  message: AtSignIcon,
} as const;

function NoteIcon({ entry }: { readonly entry: TeamEntry }) {
  const { kind } = entry;
  const Icon =
    kind === "goal" || kind === "memory" || kind === "message" ? NOTE_ICONS[kind] : SignpostIcon;
  return (
    <Icon
      aria-hidden
      className={cn("size-4", entry.status === "closed" ? "text-muted-foreground" : "text-primary")}
    />
  );
}

export function NoteRow({
  entry,
  place,
}: {
  readonly entry: TeamEntry;
  readonly place?: string | undefined;
}) {
  const gt = useGT();
  const { canWrite, openEntry } = useTeamContext();
  const { setOpen } = useTeamEntryActions(entry);
  const closed = entry.status === "closed";
  return (
    <li className={ROW}>
      <span className="flex h-5 w-4 shrink-0 items-center justify-center">
        {entry.kind === "task" ? (
          <Checkbox
            checked={closed}
            disabled={!canWrite}
            aria-label={closed ? gt`Reopen task` : gt`Mark as done`}
            onCheckedChange={(checked) => void setOpen(!checked)}
          />
        ) : (
          <NoteIcon entry={entry} />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <button
          type="button"
          dir={textDirection(entry.text)}
          className={cn(ROW_TEXT, closed && "text-muted-foreground line-through")}
          onClick={() => openEntry(entry)}
        >
          {entry.text}
        </button>
        <Author entry={entry} place={place} />
      </div>
      <TeamEntryMenu
        entry={entry}
        className="rounded-md pointer-fine:absolute pointer-fine:end-1 pointer-fine:top-1 pointer-fine:bg-background"
      />
    </li>
  );
}

function PastNotes({
  entries,
  label,
}: {
  readonly entries: ReadonlyArray<TeamEntry>;
  readonly label: string;
}) {
  const [shown, setShown] = useState(false);
  if (entries.length === 0) return null;
  return (
    <>
      <button
        type="button"
        aria-expanded={shown}
        onClick={() => setShown(!shown)}
        className="mt-0.5 flex h-7 cursor-pointer items-center gap-2.5 rounded-md px-2 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:h-11"
      >
        <ChevronRightIcon
          aria-hidden
          className={cn("size-4 shrink-0 transition-transform", shown && "rotate-90")}
        />
        {label}
      </button>
      {shown ? (
        <ul>
          {entries.map((entry) => (
            <NoteRow key={entry.id} entry={entry} />
          ))}
        </ul>
      ) : null}
    </>
  );
}

export function WorkingRow({ entry }: { readonly entry: TeamEntry }) {
  const gt = useGT();
  const { openEntry } = useTeamContext();
  const title = entry.title ?? gt`Untitled thread`;
  return (
    <li className={ROW}>
      <span className="flex h-5 w-4 shrink-0 items-center justify-center">
        <TeamAuthorIcon entry={entry} />
      </span>
      <div className="min-w-0 flex-1">
        <button
          type="button"
          dir={textDirection(title)}
          className={ROW_TEXT}
          onClick={() => openEntry(entry)}
        >
          {title}
        </button>
        <span className="flex min-w-0 items-center gap-2">
          <Author entry={entry} />
          <TeamWorkStatus entry={entry} />
        </span>
      </div>
    </li>
  );
}

export function PullRequestRow({
  pullRequest,
  entry,
}: {
  readonly pullRequest: TeamPullRequest;
  readonly entry: TeamEntry;
}) {
  const title = pullRequest.title ?? `${pullRequest.repository} #${pullRequest.number}`;
  return (
    <li className={ROW}>
      <span className="flex h-5 w-4 shrink-0 items-center justify-center">
        <TeamPullRequestIcon state={pullRequest.state} />
      </span>
      <div className="min-w-0 flex-1">
        <a
          href={pullRequest.url}
          target="_blank"
          rel="noreferrer"
          dir={textDirection(title)}
          className={ROW_TEXT}
        >
          {title}
        </a>
        <span className="flex min-w-0 gap-1.5 text-xs text-muted-foreground">
          <span className="shrink-0 tabular-nums">#{pullRequest.number}</span>
          <Author entry={entry} />
        </span>
      </div>
    </li>
  );
}

const SHOWN_CUSTOMERS = 5;

export function TeamKnowledgePanel({
  channelId,
  entries,
}: {
  readonly channelId: TeamChannelId;
  readonly entries: ReadonlyArray<TeamEntry>;
}) {
  const gt = useGT();
  const { environmentId, customers } = useTeamContext();
  const { goals, memories, decisions, pastDecisions, tasks, doneTasks, working, pullRequests } =
    teamKnowledge(entries);
  const known = byNextStep(customers.filter((customer) => customer.channelId === channelId));
  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="px-2 pt-2 pb-4">
        {working.length === 0 ? null : (
          <PanelSection title={<T>Working now</T>} count={working.length}>
            <ul>
              {working.map((entry) => (
                <WorkingRow key={entry.id} entry={entry} />
              ))}
            </ul>
          </PanelSection>
        )}
        {goals.length === 0 ? null : (
          <PanelSection
            title={<T context="team goals, a section title">Goals</T>}
            count={goals.length}
          >
            <ul>
              {goals.map((entry) => (
                <NoteRow key={entry.id} entry={entry} />
              ))}
            </ul>
          </PanelSection>
        )}
        <PanelSection
          title={<T context="team decisions, a section title">Decisions</T>}
          count={decisions.length}
        >
          {decisions.length === 0 ? (
            <EmptyHint>
              <T>What the team agrees on goes here. Agents read it before they work.</T>
            </EmptyHint>
          ) : (
            <ul>
              {decisions.map((entry) => (
                <NoteRow key={entry.id} entry={entry} />
              ))}
            </ul>
          )}
          <PastNotes
            entries={pastDecisions}
            label={gt`${plural(
              { count: pastDecisions.length },
              {
                one: part`${{ count: pastDecisions.length }} no longer applies`,
                other: part`${{ count: pastDecisions.length }} no longer apply`,
              },
            )}`}
          />
        </PanelSection>
        <PanelSection
          title={<T context="team tasks, a section title">Tasks</T>}
          count={tasks.length}
        >
          {tasks.length === 0 ? (
            <EmptyHint>
              <T>Nothing pending.</T>
            </EmptyHint>
          ) : (
            <ul>
              {tasks.map((entry) => (
                <NoteRow key={entry.id} entry={entry} />
              ))}
            </ul>
          )}
          <PastNotes
            entries={doneTasks}
            label={gt({ context: "how many team tasks are finished" })`${plural(
              { count: doneTasks.length },
              {
                one: part`${{ count: doneTasks.length }} done`,
                other: part`${{ count: doneTasks.length }} done`,
              },
            )}`}
          />
        </PanelSection>
        {known.length === 0 ? null : (
          <PanelSection title={<T>Customers</T>} count={known.length}>
            <ul>
              {known.slice(0, SHOWN_CUSTOMERS).map((customer) => (
                <CustomerRow key={customer.id} customer={customer} showsChannel={false} />
              ))}
            </ul>
            {known.length > SHOWN_CUSTOMERS ? (
              <p className="px-3 pt-1 text-xs">
                <Link
                  to="/team"
                  search={{ env: environmentId, view: "customers" }}
                  className="text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                >
                  <T>See all customers</T>
                </Link>
              </p>
            ) : null}
          </PanelSection>
        )}
        {memories.length === 0 ? null : (
          <PanelSection title={<T>What the specialists remember</T>} count={memories.length}>
            <ul>
              {memories.map((entry) => (
                <NoteRow key={entry.id} entry={entry} />
              ))}
            </ul>
          </PanelSection>
        )}
        {pullRequests.length === 0 ? null : (
          <PanelSection title={<T>Open pull requests</T>} count={pullRequests.length}>
            <ul>
              {pullRequests.map((row) => (
                <PullRequestRow key={row.pullRequest.url} {...row} />
              ))}
            </ul>
          </PanelSection>
        )}
      </div>
    </ScrollArea>
  );
}
