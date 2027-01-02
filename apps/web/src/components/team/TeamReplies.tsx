import { TEAM_ENTRY_TEXT_MAX, type TeamEntry } from "@t3tools/contracts/teamSpace";
import { T, useGT, useMessages, Var } from "gt-react";
import { SendIcon } from "lucide-react";
import { useState } from "react";

import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button, InlineButton } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";
import { TeamAttachButton, TeamDraftFiles } from "./TeamAttachments";
import { TeamAuthorIcon, TeamAuthorName, useEntryAuthorName } from "./TeamAuthor";
import { TeamMemberAvatar } from "./TeamAvatar";
import { useTeamContext } from "./teamContext";
import { changeTeamDraft, teamReplyKey, uploadedFiles, useTeamDraft } from "./teamDraftStore";
import { teamFailure } from "./teamErrors";
import { TeamExpandableText } from "./TeamExpandableText";
import { TeamFiles } from "./TeamFiles";
import { TeamTime } from "./TeamTime";
import { useTeamAttachments } from "./useTeamAttachments";

const LATEST_REPLIES = 3;

export function TeamReplies({
  work,
  replies,
  onExpand,
}: {
  readonly work: TeamEntry;
  readonly replies: ReadonlyArray<TeamEntry>;
  readonly onExpand: () => void;
}) {
  const { members } = useTeamContext();
  const [showsAll, setShowsAll] = useState(false);
  const shown = showsAll ? replies : replies.slice(-LATEST_REPLIES);
  const { member } = work.author;
  const ownerOnline = members.some(({ name, online }) => name === member && online);
  if (replies.length === 0) return null;
  return (
    <ol className="space-y-3 border-t px-3 py-2.5">
      {shown.length < replies.length ? (
        <li className="text-xs">
          <InlineButton
            tone="muted"
            touchTarget="padded"
            onClick={() => {
              onExpand();
              setShowsAll(true);
            }}
          >
            <T>Show earlier replies</T>
          </InlineButton>
        </li>
      ) : null}
      {shown.map((reply) => (
        <li key={reply.id} className="flex gap-2">
          <span className="shrink-0">
            {reply.author.agent === null ? (
              <TeamMemberAvatar name={reply.author.member} size="sm" />
            ) : (
              <TeamAuthorIcon entry={reply} />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="flex min-w-0 items-baseline gap-2 text-xs">
              <span dir="auto" className="truncate font-semibold">
                <TeamAuthorName entry={reply} />
              </span>
              <TeamTime at={reply.createdAt} />
            </p>
            <TeamExpandableText
              text={reply.text}
              lineBreaks={reply.author.agent === null}
              onExpand={onExpand}
            />
            <TeamFiles files={reply.files} />
            {reply.delivery === "pending" && !ownerOnline ? (
              <p className="mt-1 text-xs text-muted-foreground">
                <T>
                  Arrives when <Var>{member}</Var>'s computer connects.
                </T>
              </p>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function TeamReplyBox({
  work,
  onDone,
}: {
  readonly work: TeamEntry;
  readonly onDone: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { environmentId, canWrite, me } = useTeamContext();
  const reply = useAtomCommand(serverEnvironment.replyToTeamAgent);
  const key = teamReplyKey(environmentId, work.id);
  const draft = useTeamDraft(key);
  const attachments = useTeamAttachments(key);
  const [sending, setSending] = useState(false);
  const name = useEntryAuthorName(work);
  const text = draft.text.trim();
  const uploading = draft.files.some(({ uploaded }) => uploaded === null);
  const sendable =
    canWrite && !sending && !uploading && text !== "" && text.length <= TEAM_ENTRY_TEXT_MAX;
  const label = gt`Reply to ${{ name }}`;

  const send = async () => {
    if (!sendable) return;
    setSending(true);
    const result = await reply({
      environmentId,
      input: { id: work.id, text, files: uploadedFiles(draft.files) },
    });
    setSending(false);
    const error = teamFailure(result, m);
    changeTeamDraft(key, () => (error === null ? { text: "", files: [], error } : { error }));
    if (error === null) onDone();
  };

  return (
    <div
      className="border-t px-3 py-2.5"
      onDragOver={attachments.onDragOver}
      onDrop={attachments.onDrop}
    >
      <Textarea
        autoFocus
        rows={2}
        value={draft.text}
        placeholder={label}
        aria-label={label}
        onPaste={attachments.onPaste}
        onChange={(event) => {
          const next = event.target.value;
          changeTeamDraft(key, () => ({ text: next, error: null }));
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") onDone();
          if (event.key !== "Enter" || event.shiftKey) return;
          event.preventDefault();
          void send();
        }}
      />
      <TeamDraftFiles files={draft.files} onRemove={attachments.remove} />
      {draft.error === null ? null : (
        <p role="alert" className="mt-1.5 text-xs text-destructive-foreground">
          {draft.error}
        </p>
      )}
      <div className="mt-2 flex items-center gap-1.5">
        <p className="min-w-0 flex-1 text-xs text-muted-foreground">
          {work.author.member === me ? (
            <T>It continues where it left off.</T>
          ) : (
            <T>
              It continues in <Var>{work.author.member}</Var>'s thread, with their account.
            </T>
          )}
        </p>
        <TeamAttachButton disabled={!canWrite} onAttach={attachments.attach} />
        <Button size="sm" variant="ghost" onClick={onDone}>
          <T context="button, closes the box without sending">Cancel</T>
        </Button>
        <Button size="sm" disabled={!sendable} onClick={() => void send()}>
          {sending ? <Spinner /> : <SendIcon />}
          <T context="button, sends a reply to an agent">Reply</T>
        </Button>
      </div>
    </div>
  );
}
