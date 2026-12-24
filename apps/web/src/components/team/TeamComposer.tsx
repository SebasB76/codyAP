import { TEAM_ENTRY_TEXT_MAX, type TeamChannel } from "@t3tools/contracts/teamSpace";
import { T, useGT } from "gt-react";
import {
  BotIcon,
  MessageSquareIcon,
  SignpostIcon,
  SquareCheckIcon,
  WifiOffIcon,
} from "lucide-react";
import type { KeyboardEvent, ReactNode, RefObject } from "react";

import { ComposerSurface } from "../chat/ComposerSurface";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { readAgentMention, type TeamComposerMode } from "./team.logic";
import { useTeamContext } from "./teamContext";
import { changeTeamDraft, teamDraftKey, useTeamDraft } from "./teamDraftStore";
import { TeamModelPicker } from "./TeamModelPicker";
import { useTeamAgentModel } from "./useTeamAgentModel";
import { useTeamSend } from "./useTeamSend";

function ModeToggle({
  mode,
  icon,
  label,
  hint,
}: {
  readonly mode: TeamComposerMode;
  readonly icon: ReactNode;
  readonly label: string;
  readonly hint: string;
}) {
  return (
    <SharedTooltipTrigger render={<Toggle value={mode} aria-label={label} />} label={hint}>
      {icon}
      <span className="max-sm:not-in-data-pressed:hidden">{label}</span>
    </SharedTooltipTrigger>
  );
}

function ComposerNotice({ children }: { readonly children: ReactNode }) {
  return (
    <p
      role="status"
      className="mb-1.5 flex items-start gap-2 px-2 text-xs text-muted-foreground [&>svg]:mt-px [&>svg]:size-3.5 [&>svg]:shrink-0"
    >
      {children}
    </p>
  );
}

export function TeamComposer({
  channel,
  online,
  inputRef,
  autoFocus,
  onSend,
}: {
  readonly channel: TeamChannel;
  readonly online: boolean;
  readonly inputRef: RefObject<HTMLTextAreaElement | null>;
  readonly autoFocus: boolean;
  readonly onSend: () => void;
}) {
  const gt = useGT();
  const { environmentId, canWrite } = useTeamContext();
  const key = teamDraftKey(environmentId, channel.id);
  const draft = useTeamDraft(key);
  const mention = readAgentMention(draft.text);
  const mode = draft.mode ?? (mention === null ? "message" : "ask");
  const asked = mode === "ask" ? mention : null;
  const agent = useTeamAgentModel({
    environmentId,
    channel,
    picked: draft.model,
    mention: asked?.mention ?? null,
  });
  const send = useTeamSend(environmentId, channel.id);
  const text = asked === null ? draft.text.trim() : asked.request;
  const tooLong = text.length > TEAM_ENTRY_TEXT_MAX;
  const noAgent = mode === "ask" && agent.selection === null;
  const sendable = canWrite && text !== "" && !tooLong && !noAgent;
  const name = channel.name;
  const placeholder = {
    message: gt`Message #${{ name }}`,
    ask: gt`Ask your agent to do something in #${{ name }}`,
    decision: gt`What did the team decide?`,
    task: gt`What needs to be done?`,
  }[mode];
  const sendLabel = {
    message: gt({ context: "button, sends a message" })`Send`,
    ask: gt({ context: "button, sends a request to an agent" })`Ask`,
    decision: gt({ context: "button, saves a team decision" })`Save`,
    task: gt({ context: "button, saves a team task" })`Save`,
  }[mode];

  const submit = () => {
    if (!sendable) return;
    onSend();
    inputRef.current?.focus();
    void send({ mode, written: draft.text, text, model: agent.selection });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  };

  return (
    <div className="pb-safe shrink-0">
      <div className="mx-auto max-w-(--chat-content-max-width) px-3 pt-1 pb-3">
        {online ? null : (
          <ComposerNotice>
            <WifiOffIcon aria-hidden />
            <T>The team space is offline. You can read; sending comes back with it.</T>
          </ComposerNotice>
        )}
        {draft.slowSends.map(({ startedAt, text: sending }) => (
          <ComposerNotice key={startedAt}>
            <Spinner />
            <span className="truncate">{gt`Sending: ${{ text: sending }}`}</span>
          </ComposerNotice>
        ))}
        {draft.starting > 0 ? (
          <ComposerNotice>
            <Spinner />
            {agent.needsClone ? (
              <T>Getting the repository for your agent. The first time can take a minute.</T>
            ) : (
              <T>Starting your agent…</T>
            )}
          </ComposerNotice>
        ) : null}
        {draft.error === null ? null : (
          <p role="alert" className="mb-1.5 px-2 text-xs text-destructive-foreground">
            {gt`Not sent: ${{ reason: draft.error }}`}
          </p>
        )}
        {tooLong ? (
          <p role="alert" className="mb-1.5 px-2 text-xs text-destructive-foreground">
            {gt`Too long: ${{ length: text.length }} of ${{ max: TEAM_ENTRY_TEXT_MAX }} characters.`}
          </p>
        ) : null}
        {noAgent && canWrite ? (
          <ComposerNotice>
            {asked?.mention === "claude" ? (
              <T>Claude is not connected on your server. Connect it in Settings.</T>
            ) : asked?.mention === "codex" ? (
              <T>Codex is not connected on your server. Connect it in Settings.</T>
            ) : (
              <T>Connect Claude or Codex in Settings to ask your agent.</T>
            )}
          </ComposerNotice>
        ) : null}
        <ComposerSurface.Shell>
          <ComposerSurface.Host>
            <div className="relative z-2 [&_textarea]:resize-none">
              <Textarea
                ref={inputRef}
                unstyled
                rows={1}
                size="lg"
                autoFocus={autoFocus}
                value={draft.text}
                placeholder={placeholder}
                aria-label={placeholder}
                onChange={(event) => {
                  const next = event.target.value;
                  changeTeamDraft(key, () => ({ text: next, error: null }));
                }}
                onKeyDown={onKeyDown}
              />
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 px-2 pb-2">
                <ToggleGroup
                  aria-label={gt`What to send`}
                  value={[mode]}
                  onValueChange={([next]) => {
                    if (next === undefined) return;
                    changeTeamDraft(key, () => ({ mode: next as TeamComposerMode }));
                    inputRef.current?.focus();
                  }}
                >
                  <ModeToggle
                    mode="message"
                    icon={<MessageSquareIcon className="size-3.5" />}
                    label={gt({ context: "a chat message, one of the things to send" })`Message`}
                    hint={gt`The team reads it. No agent starts.`}
                  />
                  <ModeToggle
                    mode="ask"
                    icon={<BotIcon className="size-3.5" />}
                    label={gt`Ask my agent`}
                    hint={gt`Your own agent works on it and answers here. @agent does the same.`}
                  />
                  <ModeToggle
                    mode="decision"
                    icon={<SignpostIcon className="size-3.5" />}
                    label={gt({ context: "a team decision, one of the things to send" })`Decision`}
                    hint={gt`Every agent on this project reads it before working.`}
                  />
                  <ModeToggle
                    mode="task"
                    icon={<SquareCheckIcon className="size-3.5" />}
                    label={gt({ context: "a to-do item, one of the things to send" })`Task`}
                    hint={gt`Stays on the team's list until someone finishes it.`}
                  />
                </ToggleGroup>
                <div className="ms-auto flex min-w-0 items-center gap-1.5">
                  {mode === "ask" ? (
                    <TeamModelPicker
                      environmentId={environmentId}
                      agent={agent}
                      onPick={(model) => changeTeamDraft(key, () => ({ model }))}
                    />
                  ) : null}
                  <Button size="sm" disabled={!sendable} onClick={submit}>
                    {sendLabel}
                  </Button>
                </div>
              </div>
            </div>
          </ComposerSurface.Host>
        </ComposerSurface.Shell>
      </div>
    </div>
  );
}
