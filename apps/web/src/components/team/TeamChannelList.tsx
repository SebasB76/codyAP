import type {
  TeamChannel,
  TeamChannelId,
  TeamMember,
  TeamSpecialist,
} from "@t3tools/contracts/teamSpace";
import { Link } from "@tanstack/react-router";
import { part, plural, T, useGT, useMessages } from "gt-react";
import { BotIcon, HashIcon, InboxIcon, PlusIcon, StoreIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "../../lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { ScrollArea } from "../ui/scroll-area";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { TeamMemberAvatar } from "./TeamAvatar";
import { useTeamContext } from "./teamContext";
import type { TeamSearch } from "./TeamPage";
import { SpecialistFace, specialistLabel } from "./teamSpecialists";

const rowClassName = (active: boolean) =>
  cn(
    "flex h-11 items-center gap-2 rounded-(--control-radius) px-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:h-8 md:text-sm",
    active
      ? "bg-accent font-medium text-foreground"
      : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
  );

function NowRow({ active, needed }: { readonly active: boolean; readonly needed: number }) {
  const gt = useGT();
  const { environmentId } = useTeamContext();
  return (
    <Link
      to="/team"
      search={{ env: environmentId, view: "now" }}
      aria-current={active ? "page" : undefined}
      className={cn(rowClassName(active), needed > 0 && "font-semibold text-foreground")}
    >
      <InboxIcon aria-hidden className="size-4 shrink-0 text-icon-muted" />
      <span className="min-w-0 flex-1 truncate">
        <T context="team page that shows what is happening">Right now</T>
      </span>
      {needed > 0 ? (
        <Badge
          variant="warning"
          aria-label={gt`${plural(
            { count: needed },
            {
              one: part`${{ count: needed }} thing needs someone`,
              other: part`${{ count: needed }} things need someone`,
            },
          )}`}
        >
          {needed}
        </Badge>
      ) : null}
    </Link>
  );
}

function CustomersRow({ active }: { readonly active: boolean }) {
  const { environmentId, customers } = useTeamContext();
  return (
    <Link
      to="/team"
      search={{ env: environmentId, view: "customers" }}
      aria-current={active ? "page" : undefined}
      className={rowClassName(active)}
    >
      <StoreIcon aria-hidden className="size-4 shrink-0 text-icon-muted" />
      <span className="min-w-0 flex-1 truncate">
        <T>Customers</T>
      </span>
      {customers.length === 0 ? null : (
        <span className="text-xs tabular-nums">{customers.length}</span>
      )}
    </Link>
  );
}

function SpecialistRow({
  specialist,
  active,
}: {
  readonly specialist: TeamSpecialist;
  readonly active: boolean;
}) {
  const m = useMessages();
  const { environmentId, entries } = useTeamContext();
  const working = entries.some(
    ({ kind, status, specialistId }) =>
      kind === "work" && status === "working" && specialistId === specialist.id,
  );
  return (
    <li>
      <Link
        to="/team"
        search={{ env: environmentId, view: "specialist", specialist: specialist.handle }}
        aria-current={active ? "page" : undefined}
        className={rowClassName(active)}
      >
        <SpecialistFace role={specialist.role} size="sm" resting={!specialist.active} />
        <span dir="auto" className="min-w-0 flex-1 truncate">
          {specialistLabel(specialist, m)}
        </span>
        {working ? (
          <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-info-foreground">
            <span
              aria-hidden
              className="size-1.5 rounded-full bg-current motion-safe:animate-status-pulse"
            />
            <T context="agent status">Working</T>
          </span>
        ) : specialist.active ? null : (
          <span className="shrink-0 text-xs">
            <T context="a specialist that only answers when called">Off</T>
          </span>
        )}
      </Link>
    </li>
  );
}

function ChannelRow({
  channel,
  active,
  unread,
  working,
}: {
  readonly channel: TeamChannel;
  readonly active: boolean;
  readonly unread: boolean;
  readonly working: number;
}) {
  const gt = useGT();
  const { environmentId } = useTeamContext();
  return (
    <li>
      <Link
        to="/team"
        search={{ env: environmentId, channel: channel.name }}
        aria-current={active ? "page" : undefined}
        className={cn(rowClassName(active), unread && "font-semibold text-foreground")}
      >
        <HashIcon aria-hidden className="size-4 shrink-0 text-icon-muted" />
        <span dir="auto" className="min-w-0 flex-1 truncate">
          {channel.name}
        </span>
        {working > 0 ? (
          <SharedTooltipTrigger
            render={
              <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-info-foreground tabular-nums" />
            }
            label={gt`${plural(
              { count: working },
              {
                one: part`${{ count: working }} agent working`,
                other: part`${{ count: working }} agents working`,
              },
            )}`}
          >
            <BotIcon aria-hidden className="size-3.5" />
            {working}
          </SharedTooltipTrigger>
        ) : null}
        {unread ? (
          <span
            role="img"
            aria-label={gt`Unread messages`}
            className="size-2 shrink-0 rounded-full bg-primary"
          />
        ) : null}
      </Link>
    </li>
  );
}

function ListSection({
  title,
  action,
  children,
}: {
  readonly title: ReactNode;
  readonly action?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section className="px-2 pt-3">
      <div className="flex h-7 items-center justify-between ps-2">
        <h2 className="text-xs font-medium text-muted-foreground">{title}</h2>
        {action}
      </div>
      <ul className="flex flex-col gap-px">{children}</ul>
    </section>
  );
}

export function TeamChannelList({
  channels,
  members,
  activeId,
  view,
  specialist,
  needed,
  unread,
  working,
  onNewChannel,
}: {
  readonly channels: ReadonlyArray<TeamChannel>;
  readonly members: ReadonlyArray<TeamMember>;
  readonly activeId: TeamChannelId | null;
  readonly view: TeamSearch["view"];
  readonly specialist: string | undefined;
  readonly needed: number;
  readonly unread: ReadonlySet<TeamChannelId>;
  readonly working: ReadonlyMap<TeamChannelId, number>;
  readonly onNewChannel: () => void;
}) {
  const gt = useGT();
  const { environmentId, me, canWrite, specialists } = useTeamContext();
  return (
    <ScrollArea className="h-full">
      <nav aria-label={gt`Channels`} className="pb-4">
        <div className="px-2 pt-3">
          <NowRow active={view === "now"} needed={needed} />
          <CustomersRow active={view === "customers"} />
        </div>
        <ListSection
          title={<T context="team channels">Channels</T>}
          action={
            <SharedTooltipTrigger
              render={
                <Button
                  size="icon-xs"
                  variant="ghost-muted"
                  aria-label={gt`New channel`}
                  disabled={!canWrite}
                  onClick={onNewChannel}
                />
              }
              label={gt`New channel`}
            >
              <PlusIcon />
            </SharedTooltipTrigger>
          }
        >
          {channels.map((channel) => (
            <ChannelRow
              key={channel.id}
              channel={channel}
              active={channel.id === activeId}
              unread={channel.id !== activeId && unread.has(channel.id)}
              working={working.get(channel.id) ?? 0}
            />
          ))}
          {channels.length === 1 && canWrite ? (
            <li className="px-2 pt-2">
              <Button size="sm" variant="outline" onClick={onNewChannel}>
                <PlusIcon />
                <T>Add a project</T>
              </Button>
              <p className="mt-2 text-xs text-muted-foreground">
                <T>One channel per project keeps its decisions, tasks and agents together.</T>
              </p>
            </li>
          ) : null}
        </ListSection>
        <ListSection
          title={<T context="the team's agents, each with a role">Specialists</T>}
          action={
            <SharedTooltipTrigger
              render={
                <Button
                  size="icon-xs"
                  variant="ghost-muted"
                  aria-label={gt`New specialist`}
                  render={<Link to="/team" search={{ env: environmentId, view: "specialist" }} />}
                />
              }
              label={gt`New specialist`}
            >
              <PlusIcon />
            </SharedTooltipTrigger>
          }
        >
          {specialists.map((one) => (
            <SpecialistRow
              key={one.id}
              specialist={one}
              active={view === "specialist" && one.handle === specialist}
            />
          ))}
        </ListSection>
        <ListSection title={<T context="people in the team">People</T>}>
          {members
            .toSorted((a, b) => Number(b.online) - Number(a.online))
            .map((member) => (
              <li
                key={member.name}
                className="flex h-9 items-center gap-2 px-2 text-sm text-muted-foreground md:h-7"
              >
                <span className="relative">
                  <span className={cn("block", !member.online && "opacity-50 grayscale")}>
                    <TeamMemberAvatar name={member.name} size="sm" />
                  </span>
                  {member.online ? (
                    <span
                      role="img"
                      aria-label={gt({ context: "a person is connected" })`Online`}
                      className="absolute -end-0.5 -bottom-0.5 size-2 rounded-full bg-success ring-2 ring-background"
                    />
                  ) : null}
                </span>
                <span
                  dir="auto"
                  className={cn("min-w-0 truncate", member.online && "text-foreground")}
                >
                  {member.name}
                </span>
                {member.name === me ? (
                  <span className="shrink-0 text-xs">
                    <T context="marks the user's own name in a list">you</T>
                  </span>
                ) : null}
              </li>
            ))}
        </ListSection>
      </nav>
    </ScrollArea>
  );
}
