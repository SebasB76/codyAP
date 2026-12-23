import type { TeamEntry } from "@t3tools/contracts/teamSpace";
import { Link } from "@tanstack/react-router";
import { T, useGT, useMessages, Var } from "gt-react";
import { ArrowUpRightIcon, CheckIcon, CircleStopIcon, TriangleAlertIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "../../lib/utils";
import { useConnectedEnvironmentIds } from "../../state/environments";
import { textDirection } from "../../textDirection";
import { buildThreadRouteParams } from "../../threadRoutes";
import ChatMarkdown from "../ChatMarkdown";
import { Button, InlineButton } from "../ui/button";
import { isLongAnswer } from "./team.logic";
import { TeamAgentIcon, teamAuthorName } from "./teamAgents";
import { useTeamContext } from "./teamContext";
import { TeamEntryMenu } from "./TeamEntryMenu";
import { TeamPullRequestChip } from "./TeamPullRequestLink";
import { TeamTime } from "./TeamTime";

export function TeamWorkStatus({ entry }: { readonly entry: TeamEntry }) {
  const { me } = useTeamContext();
  const { member } = entry.author;
  switch (entry.status) {
    case "working":
      return (
        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-info-foreground">
          <span
            aria-hidden
            className="size-1.5 rounded-full bg-current motion-safe:animate-status-pulse"
          />
          <T context="agent status">Working</T>
        </span>
      );
    case "waiting":
      return (
        <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium text-warning-foreground">
          <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-current" />
          <span className="truncate">
            {member === me ? (
              <T context="an agent needs the user's answer">Waiting for you</T>
            ) : (
              <T context="an agent needs this person's answer">
                Waiting for <Var>{member}</Var>
              </T>
            )}
          </span>
        </span>
      );
    case "failed":
      return (
        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-destructive-foreground">
          <TriangleAlertIcon aria-hidden className="size-3.5" />
          <T context="agent status">Failed</T>
        </span>
      );
    case "stopped":
      return (
        <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
          <CircleStopIcon aria-hidden className="size-3.5" />
          <T context="agent status">Stopped</T>
        </span>
      );
    default:
      return (
        <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
          <CheckIcon aria-hidden className="size-3.5 text-success" />
          <T context="agent status">Done</T>
        </span>
      );
  }
}

function TeamThreadLink({ entry }: { readonly entry: TeamEntry }) {
  const { me } = useTeamContext();
  const connectedIds = useConnectedEnvironmentIds();
  if (entry.thread === null) return null;
  if (connectedIds.includes(entry.thread.environmentId)) {
    return (
      <Button
        size="xs"
        variant="outline"
        render={
          <Link to="/$environmentId/$threadId" params={buildThreadRouteParams(entry.thread)} />
        }
      >
        <T context="button, opens an agent's thread">Open thread</T>
        <ArrowUpRightIcon />
      </Button>
    );
  }
  return (
    <span className="text-xs text-muted-foreground">
      {entry.author.member === me ? (
        <T>Your thread, on a server that is not connected</T>
      ) : (
        <T>
          Thread on <Var>{entry.author.member}</Var>'s server
        </T>
      )}
    </span>
  );
}

export function TeamWorkCard({
  entry,
  onExpand,
}: {
  readonly entry: TeamEntry;
  readonly onExpand: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { me } = useTeamContext();
  const [expanded, setExpanded] = useState(false);
  const long = isLongAnswer(entry.text);
  const title = entry.title ?? gt`Untitled thread`;
  return (
    <article className="group/entry rounded-lg border bg-card text-sm">
      <header className="flex items-start gap-2.5 px-3 pt-2.5 pb-2">
        <span className="mt-0.5 shrink-0">
          <TeamAgentIcon agent={entry.author.agent ?? ""} />
        </span>
        <div className="min-w-0 flex-1">
          <h3
            dir={textDirection(title)}
            className="line-clamp-2 leading-5 font-medium wrap-anywhere"
          >
            {title}
          </h3>
          <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <span className="min-w-0 truncate">{teamAuthorName(entry.author, me, m)}</span>
            <TeamTime at={entry.createdAt} />
          </p>
        </div>
        <span className="flex h-5 min-w-0 shrink-0 items-center gap-1">
          <TeamEntryMenu entry={entry} />
          <TeamWorkStatus entry={entry} />
        </span>
      </header>
      {entry.text === "" ? null : (
        <div className="border-t px-3 py-2.5">
          <div className={cn(long && !expanded && "max-h-36 overflow-hidden mask-b-from-50%")}>
            <ChatMarkdown text={entry.text} cwd={undefined} />
          </div>
          {long ? (
            <p className="mt-1.5 text-xs">
              <InlineButton
                tone="muted"
                touchTarget="padded"
                aria-expanded={expanded}
                onClick={() => {
                  onExpand();
                  setExpanded(!expanded);
                }}
              >
                {expanded ? <T>Show less</T> : <T>Read the whole answer</T>}
              </InlineButton>
            </p>
          ) : null}
        </div>
      )}
      <footer className="flex flex-wrap items-center gap-1.5 px-3 pb-2.5">
        {entry.pullRequests.map((pullRequest) => (
          <TeamPullRequestChip key={pullRequest.url} pullRequest={pullRequest} />
        ))}
        <TeamThreadLink entry={entry} />
      </footer>
    </article>
  );
}
