import type { TeamEntry } from "@t3tools/contracts/teamSpace";
import { Link, useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages, Var } from "gt-react";
import {
  ArrowUpRightIcon,
  CheckIcon,
  CircleStopIcon,
  ForwardIcon,
  ReplyIcon,
  TriangleAlertIcon,
  UnplugIcon,
} from "lucide-react";
import { useState } from "react";

import { useConnectedEnvironmentIds } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { textDirection } from "../../textDirection";
import { buildThreadRouteParams } from "../../threadRoutes";
import { Button, InlineButton } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { continuationOf, originOf, repliesTo } from "./team.logic";
import { TeamAuthorIcon, TeamAuthorName } from "./TeamAuthor";
import { useTeamContext } from "./teamContext";
import { teamReplyKey, useTeamDraft } from "./teamDraftStore";
import { reportFailure, TeamEntryMenu } from "./TeamEntryMenu";
import { teamFailure } from "./teamErrors";
import { TeamExpandableText } from "./TeamExpandableText";
import { TeamPullRequestChip } from "./TeamPullRequestLink";
import { TeamQuestions } from "./TeamQuestions";
import { TeamReplies, TeamReplyBox } from "./TeamReplies";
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
    case "interrupted":
      return (
        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-warning-foreground">
          <UnplugIcon aria-hidden className="size-3.5" />
          <T context="agent status, its server went down or it was cut off before it finished">
            Interrupted
          </T>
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

function TakeOverButton({ entry }: { readonly entry: TeamEntry }) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const { environmentId, me, entries, canWrite } = useTeamContext();
  const takeOver = useAtomCommand(serverEnvironment.takeOverTeamWork);
  const [taking, setTaking] = useState(false);
  if (
    !canWrite ||
    entry.author.member === me ||
    entry.status === "working" ||
    continuationOf(entries, entry) !== undefined
  ) {
    return null;
  }
  return (
    <Button
      size="xs"
      variant="outline"
      disabled={taking}
      onClick={async () => {
        setTaking(true);
        const result = await takeOver({ environmentId, input: { id: entry.id } });
        setTaking(false);
        if (result._tag === "Success") {
          void navigate({
            to: "/$environmentId/$threadId",
            params: buildThreadRouteParams({ environmentId, threadId: result.value.threadId }),
          });
          return;
        }
        reportFailure(gt`Could not take over the work`, teamFailure(result, m));
      }}
    >
      {taking ? <Spinner /> : <ForwardIcon />}
      {taking ? (
        <T>Bringing it to your server…</T>
      ) : (
        <T context="button, the user continues a teammate's work with their own agent">
          I'll take it
        </T>
      )}
    </Button>
  );
}

function RelatedWork({ entry }: { readonly entry: TeamEntry }) {
  const { entries, openEntry } = useTeamContext();
  const origin = originOf(entries, entry);
  const continuation = continuationOf(entries, entry);
  if (origin === undefined && continuation === undefined) return null;
  return (
    <p className="flex flex-col items-start gap-0.5 px-3 pb-2 text-xs">
      {origin === undefined ? null : (
        <InlineButton tone="muted" touchTarget="padded" onClick={() => openEntry(origin)}>
          <T>
            Continues <Var>{origin.author.member}</Var>'s work
          </T>
        </InlineButton>
      )}
      {continuation === undefined ? null : (
        <InlineButton tone="muted" touchTarget="padded" onClick={() => openEntry(continuation)}>
          <T>
            <Var>{continuation.author.member}</Var> took it from here
          </T>
        </InlineButton>
      )}
    </p>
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
  const { environmentId, canWrite, entries } = useTeamContext();
  const draft = useTeamDraft(teamReplyKey(environmentId, entry.id));
  const [replying, setReplying] = useState(draft.text !== "" || draft.files.length > 0);
  const replies = repliesTo(entries, entry);
  const answered = replies.some(({ author, text }) => author.agent !== null && text === entry.text);
  const title = entry.title ?? gt`Untitled thread`;
  return (
    <article className="group/entry rounded-lg border bg-card text-sm">
      <header className="flex items-start gap-2.5 px-3 pt-2.5 pb-2">
        <span className="mt-0.5 shrink-0">
          <TeamAuthorIcon entry={entry} />
        </span>
        <div className="min-w-0 flex-1">
          <h3
            dir={textDirection(title)}
            className="line-clamp-2 leading-5 font-medium wrap-anywhere"
          >
            {title}
          </h3>
          <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <span className="min-w-0 truncate">
              <TeamAuthorName entry={entry} />
            </span>
            <TeamTime at={entry.createdAt} />
          </p>
        </div>
        <span className="flex h-5 min-w-0 shrink-0 items-center gap-1">
          <TeamEntryMenu entry={entry} />
          <TeamWorkStatus entry={entry} />
        </span>
      </header>
      <TeamReplies work={entry} replies={replies} onExpand={onExpand} />
      {entry.text === "" || answered ? null : (
        <div className="border-t px-3 py-2.5">
          <TeamExpandableText text={entry.text} onExpand={onExpand} />
        </div>
      )}
      {entry.request === null || entry.request.questions.length === 0 ? null : (
        <TeamQuestions key={entry.request.id} entry={entry} request={entry.request} />
      )}
      {entry.answer === null ? null : (
        <p dir="auto" className="border-t px-3 py-2 text-xs text-muted-foreground">
          <T>
            <Var>{entry.answer.member}</Var> answered: <Var>{entry.answer.text}</Var>
          </T>
        </p>
      )}
      <RelatedWork entry={entry} />
      {replying ? <TeamReplyBox work={entry} onDone={() => setReplying(false)} /> : null}
      <footer className="flex flex-wrap items-center gap-1.5 px-3 pb-2.5">
        {entry.pullRequests.map((pullRequest) => (
          <TeamPullRequestChip key={pullRequest.url} pullRequest={pullRequest} />
        ))}
        {replying || !canWrite || entry.request !== null ? null : (
          <Button size="xs" variant="outline" onClick={() => setReplying(true)}>
            <ReplyIcon />
            <T context="button, opens a box to reply to an agent">Reply</T>
          </Button>
        )}
        <TakeOverButton entry={entry} />
        <TeamThreadLink entry={entry} />
      </footer>
    </article>
  );
}
