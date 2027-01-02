import type { TeamApproval, TeamEntry } from "@t3tools/contracts/teamSpace";
import { T, useGT, useMessages, Var } from "gt-react";
import { CheckIcon, CopyIcon, MessageCircleIcon, PencilIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { cn } from "../../lib/utils";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { textDirection } from "../../textDirection";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";
import { canBeSent, whatsAppUrl } from "./team.logic";
import { TeamAuthorIcon, TeamAuthorName } from "./TeamAuthor";
import { useTeamContext } from "./teamContext";
import { reportFailure } from "./TeamEntryMenu";
import { teamFailure } from "./teamErrors";
import { TeamFiles } from "./TeamFiles";
import { TeamTime } from "./TeamTime";

function Request({ approval }: { readonly approval: TeamApproval }) {
  const { action, recipient } = approval;
  switch (action) {
    case "message":
      return recipient === null ? (
        <T context="what an agent asks the team to approve">Message to a customer</T>
      ) : (
        <T context="what an agent asks the team to approve">
          Message to <Var>{recipient}</Var>
        </T>
      );
    case "publish":
      return <T context="what an agent asks the team to approve">Something to publish</T>;
    case "release":
      return <T context="what an agent asks the team to approve">A new version</T>;
    case "money":
      return <T context="what an agent asks the team to approve">Money</T>;
    case "other":
      return <T context="what an agent asks the team to approve">Needs approval</T>;
  }
}

function Verdict({ verdict }: { readonly verdict: NonNullable<TeamApproval["verdict"]> }) {
  const { outcome, member, comment, at } = verdict;
  if (outcome === "replaced") {
    return (
      <p className="text-xs text-muted-foreground">
        <T>A newer version replaced this one.</T>
      </p>
    );
  }
  return (
    <div className="text-xs">
      <p className="flex flex-wrap items-center gap-x-1.5 text-muted-foreground">
        <span
          className={cn(
            "inline-flex items-center gap-1 font-medium",
            outcome === "approved" && "text-success-foreground",
            outcome === "changes" && "text-warning-foreground",
          )}
        >
          {outcome === "approved" ? (
            <CheckIcon aria-hidden className="size-3.5" />
          ) : outcome === "changes" ? (
            <PencilIcon aria-hidden className="size-3.5" />
          ) : (
            <XIcon aria-hidden className="size-3.5" />
          )}
          {outcome === "approved" ? (
            <T>
              Approved by <Var>{member}</Var>
            </T>
          ) : outcome === "changes" ? (
            <T>
              <Var>{member}</Var> asked for changes
            </T>
          ) : (
            <T>
              Discarded by <Var>{member}</Var>
            </T>
          )}
        </span>
        <TeamTime at={at} />
      </p>
      {comment === null ? null : (
        <p dir="auto" className="mt-1 whitespace-pre-wrap wrap-anywhere">
          {comment}
        </p>
      )}
    </div>
  );
}

function SendApproved({ entry }: { readonly entry: TeamEntry }) {
  const gt = useGT();
  const m = useMessages();
  const { environmentId, canWrite, customers } = useTeamContext();
  const customer = customers.find(({ id }) => id === entry.approval?.customerId);
  const phone = customer?.phone ?? entry.approval?.phone ?? null;
  const markSent = useAtomCommand(serverEnvironment.markTeamMessageSent);
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  const [saving, setSaving] = useState(false);
  return (
    <>
      <Button
        size="sm"
        render={<a href={whatsAppUrl(phone, entry.text)} target="_blank" rel="noreferrer" />}
      >
        <MessageCircleIcon />
        <T>Open in WhatsApp</T>
      </Button>
      <Button size="sm" variant="outline" onClick={() => copyToClipboard(entry.text)}>
        {isCopied ? <CheckIcon /> : <CopyIcon />}
        {isCopied ? (
          <T context="the text is on the clipboard">Copied</T>
        ) : (
          <T context="button, copies the approved message">Copy</T>
        )}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={!canWrite || saving}
        onClick={async () => {
          setSaving(true);
          const result = await markSent({ environmentId, input: { id: entry.id } });
          setSaving(false);
          reportFailure(gt`Could not save the change`, teamFailure(result, m));
        }}
      >
        <CheckIcon />
        <T context="button, the person already sent the approved message">I sent it</T>
      </Button>
    </>
  );
}

function Decide({ entry }: { readonly entry: TeamEntry }) {
  const gt = useGT();
  const m = useMessages();
  const { environmentId, canWrite } = useTeamContext();
  const decide = useAtomCommand(serverEnvironment.decideTeamApproval);
  const [correcting, setCorrecting] = useState(false);
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);
  const blocked = !canWrite || saving;
  const settle = async (outcome: "approved" | "changes" | "rejected") => {
    setSaving(true);
    const result = await decide({
      environmentId,
      input: {
        id: entry.id,
        outcome,
        ...(outcome === "changes" ? { comment: comment.trim() } : {}),
      },
    });
    setSaving(false);
    reportFailure(gt`Could not save the decision`, teamFailure(result, m));
  };
  const placeholder = gt`What should change?`;
  if (correcting) {
    return (
      <form
        className="w-full space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (comment.trim() !== "") void settle("changes");
        }}
      >
        <Textarea
          autoFocus
          rows={2}
          value={comment}
          placeholder={placeholder}
          aria-label={placeholder}
          onChange={(event) => setComment(event.target.value)}
        />
        <div className="flex justify-end gap-1.5">
          <Button size="sm" variant="ghost" onClick={() => setCorrecting(false)}>
            <T context="button, closes the box without sending">Cancel</T>
          </Button>
          <Button type="submit" size="sm" disabled={blocked || comment.trim() === ""}>
            <T>Ask for changes</T>
          </Button>
        </div>
      </form>
    );
  }
  return (
    <>
      <Button size="sm" disabled={blocked} onClick={() => void settle("approved")}>
        <CheckIcon />
        <T context="button, a teammate approves what an agent prepared">Approve</T>
      </Button>
      <Button size="sm" variant="outline" disabled={blocked} onClick={() => setCorrecting(true)}>
        <PencilIcon />
        <T>Ask for changes</T>
      </Button>
      <Button
        size="sm"
        variant="ghost-destructive"
        disabled={blocked}
        onClick={() => void settle("rejected")}
      >
        <T context="button, a teammate discards what an agent prepared">Discard</T>
      </Button>
    </>
  );
}

export function TeamApprovalCard({ entry }: { readonly entry: TeamEntry }) {
  const { approval, status, title, text } = entry;
  if (approval === null) return null;
  const { verdict, sentBy } = approval;
  const open = status === "open";
  const replaced = verdict?.outcome === "replaced";
  return (
    <article
      className={cn(
        "rounded-lg border bg-card text-sm",
        open && "border-warning/40",
        replaced && "opacity-64",
      )}
    >
      <header className="flex items-start gap-2.5 px-3 pt-2.5">
        <span className="mt-0.5 shrink-0">
          <TeamAuthorIcon entry={entry} />
        </span>
        <div className="min-w-0 flex-1">
          <p className={cn("text-xs font-medium", open && "text-warning-foreground")}>
            <Request approval={approval} />
          </p>
          <h3 dir={textDirection(title ?? "")} className="leading-5 font-medium wrap-anywhere">
            {title}
          </h3>
          <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <span className="truncate">
              <TeamAuthorName entry={entry} />
            </span>
            <TeamTime at={entry.createdAt} />
          </p>
        </div>
      </header>
      {replaced ? null : (
        <div className="px-3 pt-2.5">
          <p
            dir={textDirection(text)}
            className="max-h-80 overflow-y-auto rounded-md border bg-background px-3 py-2 whitespace-pre-wrap wrap-anywhere"
          >
            {text}
          </p>
          <TeamFiles files={entry.files} />
        </div>
      )}
      {verdict === null ? null : (
        <div className="px-3 pt-2.5">
          <Verdict verdict={verdict} />
          {sentBy === null ? null : (
            <p className="mt-1 text-xs text-muted-foreground">
              <T>
                <Var>{sentBy}</Var> sent it.
              </T>
            </p>
          )}
        </div>
      )}
      <footer className="flex flex-wrap items-center gap-1.5 px-3 pt-2.5 pb-2.5 empty:pt-0">
        {open ? <Decide entry={entry} /> : canBeSent(entry) ? <SendApproved entry={entry} /> : null}
      </footer>
    </article>
  );
}
