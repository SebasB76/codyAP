import {
  buildPendingUserInputAnswers,
  isPendingUserInputOptionSelected,
  type PendingUserInputAnswer,
  type PendingUserInputDraftAnswer,
  setPendingUserInputCustomAnswer,
  togglePendingUserInputOptionSelection,
} from "@t3tools/client-runtime/state/pending-user-input";
import type { TeamEntry, TeamRequest } from "@t3tools/contracts/teamSpace";
import { T, useGT, useMessages } from "gt-react";
import { SendIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "../../lib/utils";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { textDirection } from "../../textDirection";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { useTeamContext } from "./teamContext";
import { teamFailure } from "./teamErrors";

type Drafts = Readonly<Record<string, PendingUserInputDraftAnswer>>;

export function TeamQuestions({
  entry,
  request,
}: {
  readonly entry: TeamEntry;
  readonly request: TeamRequest;
}) {
  const gt = useGT();
  const m = useMessages();
  const { environmentId, canWrite } = useTeamContext();
  const answerAgent = useAtomCommand(serverEnvironment.answerTeamAgent);
  const [drafts, setDrafts] = useState<Drafts>({});
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { questions } = request;
  const answers = buildPendingUserInputAnswers(questions, drafts);
  const oneTap = questions.length === 1 && questions[0]?.multiSelect !== true;
  const writing = Object.values(drafts).some((draft) => (draft.customAnswer ?? "") !== "");

  const send = async (chosen: Readonly<Record<string, PendingUserInputAnswer>>) => {
    setSending(true);
    setError(null);
    const result = await answerAgent({
      environmentId,
      input: { id: entry.id, requestId: request.id, answers: chosen },
    });
    setSending(false);
    setError(teamFailure(result, m));
  };

  return (
    <form
      className="space-y-3 border-t px-3 py-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (answers !== null) void send(answers);
      }}
    >
      {questions.map((question) => {
        const draft = drafts[question.id];
        const change = (next: PendingUserInputDraftAnswer) =>
          setDrafts({ ...drafts, [question.id]: next });
        return (
          <fieldset key={question.id} disabled={!canWrite || sending} className="min-w-0 space-y-2">
            <legend dir={textDirection(question.question)} className="font-medium wrap-anywhere">
              {question.question}
            </legend>
            {question.options.length === 0 ? null : (
              <div className="grid gap-1.5 sm:grid-cols-2">
                {question.options.map((option) => {
                  const value = option.value ?? option.label;
                  const selected = isPendingUserInputOptionSelected(question, draft, value);
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={selected}
                      className={cn(
                        "flex min-h-11 cursor-pointer flex-col items-start justify-center gap-0.5 rounded-(--control-radius) border bg-background px-3 py-2 text-start font-medium outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-64",
                        selected && "border-primary bg-primary/8",
                      )}
                      onClick={() => {
                        const next = togglePendingUserInputOptionSelection(question, draft, value);
                        change(next);
                        const ready = buildPendingUserInputAnswers(questions, {
                          [question.id]: next,
                        });
                        if (oneTap && ready !== null) void send(ready);
                      }}
                    >
                      <span dir="auto" className="wrap-anywhere">
                        {option.label}
                      </span>
                      {option.description === option.label ? null : (
                        <span
                          dir="auto"
                          className="text-xs font-normal wrap-anywhere text-muted-foreground"
                        >
                          {option.description}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
            {question.allowCustomAnswer === false ? null : (
              <Input
                dir="auto"
                value={draft?.customAnswer ?? ""}
                placeholder={gt`Or write your own answer`}
                aria-label={gt`Or write your own answer`}
                onChange={(event) =>
                  change(setPendingUserInputCustomAnswer(question, draft, event.target.value))
                }
              />
            )}
          </fieldset>
        );
      })}
      {oneTap && !writing ? null : (
        <Button type="submit" size="sm" disabled={!canWrite || sending || answers === null}>
          <SendIcon />
          <T context="button, sends the answer an agent is waiting for">Answer</T>
        </Button>
      )}
      {error === null ? null : (
        <p role="alert" className="text-xs text-destructive-foreground">
          {error}
        </p>
      )}
    </form>
  );
}
