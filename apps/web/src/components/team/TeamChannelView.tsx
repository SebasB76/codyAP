import type { TeamChannel, TeamEntry } from "@t3tools/contracts/teamSpace";
import { part, plural, useGT } from "gt-react";
import { useRef, useState } from "react";

import { useMediaQuery } from "../../hooks/useMediaQuery";
import { ScrollToEndButton } from "../chat/TimelineOverlays";
import { latestEntryAt, type TeamComposerMode } from "./team.logic";
import { useTeamContext } from "./teamContext";
import { changeTeamDraft, teamDraftKey } from "./teamDraftStore";
import { TeamComposer } from "./TeamComposer";
import { TeamEmptyChannel } from "./TeamEmptyChannel";
import { TeamTimeline } from "./TeamTimeline";
import { useMarkChannelSeen } from "./useTeamSpace";
import { useStickToEnd } from "./useStickToEnd";

export function TeamChannelView({
  channel,
  entries,
  online,
  onlyChannel,
  focusId,
  focusKey,
  onNewChannel,
}: {
  readonly channel: TeamChannel;
  readonly entries: ReadonlyArray<TeamEntry>;
  readonly online: boolean;
  readonly onlyChannel: boolean;
  readonly focusId: string | undefined;
  readonly focusKey: string;
  readonly onNewChannel: () => void;
}) {
  const gt = useGT();
  const { environmentId, me } = useTeamContext();
  const input = useRef<HTMLTextAreaElement | null>(null);
  const finePointer = useMediaQuery({ pointer: "fine" });
  const focusedEntry = entries.some((entry) => entry.id === focusId);
  const { attach, atEnd, onScroll, release, scrollToEnd } = useStickToEnd(!focusedEntry);
  const latestAt = latestEntryAt(entries);
  const [readUntil, setReadUntil] = useState(latestAt);
  if (atEnd && readUntil !== latestAt) setReadUntil(latestAt);
  const waiting = entries.filter(
    (entry) => entry.createdAt > readUntil && entry.author.member !== me,
  ).length;
  useMarkChannelSeen(environmentId, channel.id, latestAt);

  const start = (mode: TeamComposerMode | null, text?: string) => {
    changeTeamDraft(teamDraftKey(environmentId, channel.id), () => ({
      mode,
      ...(text === undefined ? {} : { text }),
    }));
    input.current?.focus();
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="relative min-h-0 flex-1">
        <div
          ref={attach}
          onScroll={onScroll}
          className="scrollbar-gutter-both h-full overflow-x-hidden overflow-y-auto overscroll-y-contain"
        >
          <div className="flow-root min-h-full">
            {entries.length === 0 ? (
              <TeamEmptyChannel
                channel={channel}
                onlyChannel={onlyChannel}
                onStart={start}
                onNewChannel={onNewChannel}
              />
            ) : (
              <TeamTimeline
                entries={entries}
                focusId={focusId}
                focusKey={focusKey}
                onExpand={release}
              />
            )}
          </div>
        </div>
        {atEnd ? null : (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center">
            <ScrollToEndButton
              bottom={0}
              summary={
                waiting === 0
                  ? null
                  : gt`${plural(
                      { count: waiting },
                      {
                        one: part`${{ count: waiting }} new`,
                        other: part`${{ count: waiting }} new`,
                      },
                    )}`
              }
              onScrollToEnd={scrollToEnd}
            />
          </div>
        )}
      </div>
      <TeamComposer
        channel={channel}
        online={online}
        inputRef={input}
        autoFocus={finePointer && !focusedEntry}
        onSend={scrollToEnd}
      />
    </div>
  );
}
