import type { TeamChannel, TeamEntry, TeamRoutine } from "@t3tools/contracts/teamSpace";
import { Link } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { HashIcon } from "lucide-react";
import type { ReactNode } from "react";

import codyResting from "../../assets/cody-resting.png";
import { InlineButton } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "../ui/empty";
import { ScrollArea } from "../ui/scroll-area";
import { neededCount, type TeamNow as TeamNowEntries } from "./team.logic";
import { TeamApprovalCard } from "./TeamApprovalCard";
import { useTeamContext } from "./teamContext";
import { CustomerRow } from "./TeamCustomers";
import { NoteRow, PanelSection, PullRequestRow, WorkingRow } from "./TeamKnowledgePanel";
import { RoutineFailure } from "./TeamRoutines";
import { SpecialistFace } from "./teamSpecialists";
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
            {entry.kind === "approval" ? (
              <TeamApprovalCard entry={entry} />
            ) : (
              <TeamWorkCard entry={entry} onExpand={keepPosition} />
            )}
          </li>
        ))}
      </ul>
    </PanelSection>
  );
}

function FailedRoutineRow({ routine }: { readonly routine: TeamRoutine }) {
  const { environmentId, specialists } = useTeamContext();
  const specialist = specialists.find(({ id }) => id === routine.specialistId);
  if (routine.failure === null || specialist === undefined) return null;
  return (
    <li>
      <Link
        to="/team"
        search={{ env: environmentId, view: "specialist", specialist: specialist.handle }}
        className="flex items-start gap-2.5 rounded-md px-2 py-1.5 text-sm outline-none hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <SpecialistFace role={specialist.role} size="sm" />
        <span className="min-w-0 flex-1">
          <span dir="auto" className="line-clamp-2 wrap-anywhere">
            {routine.request}
          </span>
          <RoutineFailure failure={routine.failure} />
        </span>
      </Link>
    </li>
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
  const {
    mentions,
    approvals,
    toSend,
    dueCustomers,
    failedRoutines,
    waiting,
    stuck,
    working,
    pullRequests,
  } = now;
  return (
    <ScrollArea className="min-h-0 flex-1">
      <section
        aria-label={gt({ context: "team page that shows what is happening" })`Right now`}
        className="mx-auto w-full max-w-(--chat-content-max-width) px-2 pt-4 pb-10"
      >
        {neededCount(now) > 0 ? null : (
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
                <T>Nothing needs you now</T>
              </EmptyTitle>
              <EmptyDescription>
                <T>
                  Approvals, questions and the next steps with customers show up here for the team.
                </T>
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
        <Unattended
          title={<T context="things an agent prepared, a section title">To approve</T>}
          entries={approvals}
          channels={channels}
        />
        <Unattended
          title={<T context="approved messages nobody sent yet, a section title">Ready to send</T>}
          entries={toSend}
          channels={channels}
        />
        {mentions.length === 0 ? null : (
          <PanelSection
            title={<T context="messages that mention the user, a section title">For you</T>}
            count={mentions.length}
          >
            <ul>
              {mentions.map((entry) => (
                <NoteRow
                  key={entry.id}
                  entry={entry}
                  place={channels.find(({ id }) => id === entry.channelId)?.name}
                />
              ))}
            </ul>
          </PanelSection>
        )}
        {dueCustomers.length === 0 ? null : (
          <PanelSection
            title={
              <T context="customers whose next step is due, a section title">Customers today</T>
            }
            count={dueCustomers.length}
          >
            <ul>
              {dueCustomers.map((customer) => (
                <CustomerRow key={customer.id} customer={customer} showsChannel />
              ))}
            </ul>
          </PanelSection>
        )}
        {failedRoutines.length === 0 ? null : (
          <PanelSection title={<T>Routines that did not start</T>} count={failedRoutines.length}>
            <ul>
              {failedRoutines.map((routine) => (
                <FailedRoutineRow key={routine.id} routine={routine} />
              ))}
            </ul>
          </PanelSection>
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
