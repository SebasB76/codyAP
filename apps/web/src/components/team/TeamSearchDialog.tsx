import type { TeamChannel, TeamEntry } from "@t3tools/contracts/teamSpace";
import { T, useGT, useMessages } from "gt-react";
import {
  BrainIcon,
  MessageSquareIcon,
  SignpostIcon,
  SquareCheckIcon,
  StampIcon,
  TargetIcon,
} from "lucide-react";
import { useRef, useState, type RefObject } from "react";

import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { textDirection } from "../../textDirection";
import {
  Command,
  CommandDialog,
  CommandDialogPopup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandPanel,
} from "../ui/command";
import { TeamAuthorIcon, TeamAuthorName } from "./TeamAuthor";
import { useTeamContext } from "./teamContext";
import { teamFailure } from "./teamErrors";
import { TeamTime } from "./TeamTime";

const SEARCH_DELAY_MS = 150;
const SEARCH_MAX = 200;

interface SearchOutcome {
  readonly query: string;
  readonly entries: ReadonlyArray<TeamEntry>;
  readonly error: string | null;
}

const NO_OUTCOME: SearchOutcome = { query: "", entries: [], error: null };

function useTeamSearch() {
  const m = useMessages();
  const { environmentId } = useTeamContext();
  const searchTeam = useAtomCommand(serverEnvironment.searchTeamSpace);
  const [query, setQuery] = useState("");
  const [outcome, setOutcome] = useState(NO_OUTCOME);
  const latest = useRef("");
  const run = async (wanted: string) => {
    if (latest.current !== wanted) return;
    const result = await searchTeam({ environmentId, input: { query: wanted } });
    if (latest.current !== wanted) return;
    setOutcome({
      query: wanted,
      entries: result._tag === "Success" ? result.value.entries : [],
      error: teamFailure(result, m),
    });
  };
  return {
    query,
    outcome,
    searching: query.trim() !== outcome.query,
    search: (next: string) => {
      const typed = next.slice(0, SEARCH_MAX);
      const wanted = typed.trim();
      setQuery(typed);
      latest.current = wanted;
      if (wanted === "") setOutcome(NO_OUTCOME);
      else window.setTimeout(() => void run(wanted), SEARCH_DELAY_MS);
    },
  };
}

function EntryIcon({ entry }: { readonly entry: TeamEntry }) {
  switch (entry.kind) {
    case "decision":
      return <SignpostIcon aria-hidden className="size-4 text-primary" />;
    case "task":
      return <SquareCheckIcon aria-hidden className="size-4 text-muted-foreground" />;
    case "work":
      return <TeamAuthorIcon entry={entry} />;
    case "goal":
      return <TargetIcon aria-hidden className="size-4 text-primary" />;
    case "memory":
      return <BrainIcon aria-hidden className="size-4 text-primary" />;
    case "approval":
      return <StampIcon aria-hidden className="size-4 text-muted-foreground" />;
    default:
      return <MessageSquareIcon aria-hidden className="size-4 text-muted-foreground" />;
  }
}

function SearchResults({
  channels,
  onPick,
}: {
  readonly channels: ReadonlyArray<TeamChannel>;
  readonly onPick: (entry: TeamEntry) => void;
}) {
  const gt = useGT();
  const { query, outcome, searching, search } = useTeamSearch();
  const names = new Map(channels.map((channel) => [channel.id, channel.name]));
  const message =
    outcome.error ??
    (query.trim() === "" ? (
      <T>Search messages, decisions, tasks and agent answers in every channel.</T>
    ) : searching ? (
      <T>Searching…</T>
    ) : (
      <T>Nothing found. Try fewer words.</T>
    ));
  return (
    <Command
      mode="none"
      items={outcome.entries.map((entry) => entry.id)}
      value={query}
      onValueChange={search}
    >
      <CommandInput placeholder={gt`Search the team`} />
      <CommandPanel className="flex max-h-[min(28rem,70vh)] min-h-0 flex-col">
        {outcome.entries.length === 0 ? (
          <p role="status" className="px-5 pt-3 pb-6 text-sm text-muted-foreground">
            {message}
          </p>
        ) : (
          <CommandList>
            {outcome.entries.map((entry) => {
              const text = entry.title ?? entry.text;
              return (
                <CommandItem key={entry.id} value={entry.id} onClick={() => onPick(entry)}>
                  <span className="flex min-w-0 flex-1 items-start gap-3">
                    <span className="flex h-5 shrink-0 items-center">
                      <EntryIcon entry={entry} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        dir={textDirection(text)}
                        className="line-clamp-2 text-sm leading-5 wrap-anywhere"
                      >
                        {text}
                      </span>
                      <span className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                        <bdi className="truncate">#{names.get(entry.channelId)}</bdi>
                        <bdi className="truncate">
                          <TeamAuthorName entry={entry} />
                        </bdi>
                        <TeamTime at={entry.createdAt} withDate />
                      </span>
                    </span>
                  </span>
                </CommandItem>
              );
            })}
          </CommandList>
        )}
      </CommandPanel>
    </Command>
  );
}

export function TeamSearchDialog({
  open,
  onOpenChange,
  returnFocus,
  channels,
  onPick,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly returnFocus: RefObject<HTMLButtonElement | null>;
  readonly channels: ReadonlyArray<TeamChannel>;
  readonly onPick: (entry: TeamEntry) => void;
}) {
  const gt = useGT();
  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <CommandDialogPopup
          aria-label={gt`Search the team`}
          className="overflow-hidden"
          finalFocus={returnFocus}
          onBackdropPointerDown={() => onOpenChange(false)}
        >
          <SearchResults channels={channels} onPick={onPick} />
        </CommandDialogPopup>
      ) : null}
    </CommandDialog>
  );
}
