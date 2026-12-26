import type { TeamChannel, TeamEntry } from "@t3tools/contracts/teamSpace";
import { T, useGT } from "gt-react";
import { HashIcon } from "lucide-react";
import type { ReactNode } from "react";

import codyResting from "../../assets/cody-resting.png";
import { InlineButton } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "../ui/empty";
import { ScrollArea } from "../ui/scroll-area";
import type { TeamNow as TeamNowEntries } from "./team.logic";
import { useTeamContext } from "./teamContext";
import { PanelSection, PullRequestRow, WorkingRow } from "./TeamKnowledgePanel";
import { TeamWorkCard } from "./TeamWorkCard";

const keepPosition = () => {};

function Unattended({
  title,
  entries,
  channels,
}: {
  readonly title: ReactNode;
  readonly entries: ReadonlyArray<TeamEntry>;
  readonly channels: ReadonlyArray<TeamChannel>;
}) {
  const { openEntry } = useTeamContext();
  if (entries.length === 0) return null;
  return (
    <PanelSection title={title} count={entries.length}>
      <ul className="space-y-3 px-2 pt-1">
        {entries.map((entry) => (
          <li key={entry.id}>
            <p className="mb-1 text-xs">
              <InlineButton tone="muted" touchTarget="padded" onClick={() => openEntry(entry)}>
                <HashIcon aria-hidden className="inline size-3" />
                {channels.find(({ id }) => id === entry.channelId)?.name}
              </InlineButton>
            </p>
            <TeamWorkCard entry={entry} onExpand={keepPosition} />
          </li>
        ))}
      </ul>
    </PanelSection>
  );
}

export function TeamNow({
  now,
  channels,
}: {
  readonly now: TeamNowEntries;
  readonly channels: ReadonlyArray<TeamChannel>;
}) {
  const gt = useGT();
  const { waiting, stuck, working, pullRequests } = now;
  return (
    <ScrollArea className="min-h-0 flex-1">
      <section
        aria-label={gt({ context: "team page that shows what is happening" })`Right now`}
        className="mx-auto w-full max-w-(--chat-content-max-width) px-2 pt-4 pb-10"
      >
        {waiting.length + stuck.length > 0 ? null : (
          <Empty size="compact" className="flex-none">
            <EmptyHeader>
              <EmptyMedia>
                <img
                  src={codyResting}
                  alt=""
                  width={146}
                  height={128}
                  className="mb-3 [image-rendering:pixelated]"
                />
              </EmptyMedia>
              <EmptyTitle>
                <T>No agent needs anyone</T>
              </EmptyTitle>
              <EmptyDescription>
                <T>When an agent has a question or gets stuck, it shows up here for the team.</T>
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
        <Unattended
          title={<T context="agents that asked something, a section title">Need an answer</T>}
          entries={waiting}
          channels={channels}
        />
        <Unattended
          title={<T context="agents that failed or were cut off, a section title">Stuck</T>}
          entries={stuck}
          channels={channels}
        />
        {working.length === 0 ? null : (
          <PanelSection title={<T>Working now</T>} count={working.length}>
            <ul>
              {working.map((entry) => (
                <WorkingRow key={entry.id} entry={entry} />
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
      </section>
    </ScrollArea>
  );
}
