import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { TeamEntry, TeamSpaceSnapshot } from "@t3tools/contracts/teamSpace";
import { Link, Navigate, useNavigate, useSearch } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import {
  ArrowLeftIcon,
  HashIcon,
  LightbulbIcon,
  MessagesSquareIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";
import * as Schema from "effect/Schema";
import { useRef, useState, type ReactNode, type RefObject } from "react";

import { isElectron } from "~/env";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { usePanelAnimationSettings } from "../../panelAnimations";
import { useEnvironments } from "../../state/environments";
import { RightPanelSheet } from "../RightPanelSheet";
import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "../ui/empty";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarInset, useSidebar } from "../ui/sidebar";
import { Skeleton } from "../ui/skeleton";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { NewChannelDialog } from "./NewChannelDialog";
import { channelEntries, neededCount, shownWithin, workingCounts } from "./team.logic";
import { TeamChannelList } from "./TeamChannelList";
import { TeamChannelView } from "./TeamChannelView";
import { TeamContext } from "./teamContext";
import { TeamCustomers } from "./TeamCustomers";
import { useTeamEnvironmentIds, useTeamStarting } from "./teamEnvironments";
import { TeamKnowledgePanel } from "./TeamKnowledgePanel";
import { TeamNow } from "./TeamNow";
import { TeamSearchDialog } from "./TeamSearchDialog";
import { TeamSpecialistPage } from "./TeamSpecialistPage";
import { useTeamNow, useTeamSpace, useUnreadChannels } from "./useTeamSpace";

export interface TeamSearch {
  readonly env?: string | undefined;
  readonly channel?: string | undefined;
  readonly entry?: string | undefined;
  readonly view?: "now" | "customers" | "specialist" | undefined;
  readonly specialist?: string | undefined;
}

function TeamHeader({ children }: { readonly children: ReactNode }) {
  return (
    <WorkspacePageHeader electron={isElectron} className="border-b">
      {children}
    </WorkspacePageHeader>
  );
}

function TeamLoading() {
  return (
    <>
      <TeamHeader>
        <h1 className="text-sm font-medium">
          <T context="the page where the team talks">Team</T>
        </h1>
      </TeamHeader>
      <div role="status" className="mx-auto w-full max-w-(--chat-content-max-width) flex-1 p-6">
        <span className="sr-only">
          <T>Loading the team space…</T>
        </span>
        {[40, 72, 56, 64].map((width) => (
          <div key={width} className="flex gap-3 py-3">
            <Skeleton shape="pill" className="size-7" />
            <div className="flex-1 space-y-2 pt-1">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-3" style={{ width: `${width}%` }} />
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function TeamUnavailable({ error }: { readonly error: string | null }) {
  return (
    <>
      <TeamHeader>
        <h1 className="text-sm font-medium">
          <T context="the page where the team talks">Team</T>
        </h1>
      </TeamHeader>
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <MessagesSquareIcon />
          </EmptyMedia>
          <EmptyTitle>
            <T>The team space is not answering</T>
          </EmptyTitle>
          <EmptyDescription>
            {error ?? <T>It opens by itself as soon as it is back.</T>}
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </>
  );
}

function EnvironmentPicker({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const navigate = useNavigate();
  const ids = useTeamEnvironmentIds();
  const { environments } = useEnvironments();
  if (ids.length < 2) return null;
  const labels = new Map(environments.map((entry) => [entry.environmentId, entry.label]));
  return (
    <Select
      value={environmentId}
      onValueChange={(env) => {
        if (env !== null) void navigate({ to: "/team", search: { env } });
      }}
    >
      <SelectTrigger
        size="sm"
        className="w-auto max-w-48"
        aria-label={gt({ context: "a T3 Code server to pick" })`Environment`}
      >
        <SelectValue>{labels.get(environmentId) ?? environmentId}</SelectValue>
      </SelectTrigger>
      <SelectPopup>
        {ids.map((id) => (
          <SelectItem key={id} value={id}>
            {labels.get(id) ?? id}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

function HeaderAction({
  label,
  pressed,
  buttonRef,
  onClick,
  children,
}: {
  readonly label: string;
  readonly pressed?: boolean;
  readonly buttonRef?: RefObject<HTMLButtonElement | null>;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <SharedTooltipTrigger
      render={
        <Button
          ref={buttonRef}
          size="icon-sm"
          variant="ghost"
          aria-label={label}
          aria-pressed={pressed}
          data-pressed={pressed || undefined}
          onClick={onClick}
        />
      }
      label={label}
      side="bottom"
    >
      {children}
    </SharedTooltipTrigger>
  );
}

function TeamSpaceView({
  environmentId,
  space,
  online,
  canWrite,
}: {
  readonly environmentId: EnvironmentId;
  readonly space: TeamSpaceSnapshot;
  readonly online: boolean;
  readonly canWrite: boolean;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const search = useSearch({ from: "/_chat/team" });
  const sidebar = useSidebar();
  const phone = sidebar.isMobile;
  const wide = useMediaQuery({ min: sidebar.open && !phone ? 1280 : 1024 });
  const panelAnimations = usePanelAnimationSettings();
  const unread = useUnreadChannels(environmentId);
  const [panelShown, setPanelShown] = useLocalStorage(
    "t3code.teamPanelShown",
    true,
    Schema.Boolean,
  );
  const [sheetOpen, setSheetOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [searching, setSearching] = useState(false);
  const searchButton = useRef<HTMLButtonElement | null>(null);
  const [found, setFound] = useState<ReadonlyArray<TeamEntry>>([]);
  const [focusKey, setFocusKey] = useState(0);

  const named = space.channels.find((channel) => channel.name === search.channel);
  const { view } = search;
  const channel =
    view === undefined ? (named ?? (phone ? undefined : space.channels[0])) : undefined;
  const specialist = space.specialists.find(({ handle }) => handle === search.specialist) ?? null;
  const now = useTeamNow(environmentId, space);
  const entries = channel ? channelEntries(space.entries, channel.id, found) : [];
  const newChannel = () => setCreating(true);
  const openEntry = (entry: TeamEntry) => {
    const target = space.channels.find(({ id }) => id === entry.channelId);
    if (target === undefined) return;
    setSheetOpen(false);
    setSearching(false);
    setFocusKey(focusKey + 1);
    if (!space.entries.some(({ id }) => id === entry.id)) setFound([...found, entry]);
    void navigate({
      to: "/team",
      search: {
        env: environmentId,
        channel: target.name,
        entry: shownWithin(space.entries, entry),
      },
    });
  };
  const knowledgeTitle = gt`What the team knows`;

  return (
    <TeamContext value={{ ...space, environmentId, canWrite, openEntry }}>
      <TeamHeader>
        {phone && (channel || view) ? (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={gt`Back to channels`}
            render={<Link to="/team" search={{ env: environmentId }} />}
          >
            <ArrowLeftIcon />
          </Button>
        ) : null}
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          {channel ? (
            <>
              <h1 className="flex min-w-0 items-center gap-1 text-sm font-semibold">
                <HashIcon aria-hidden className="size-4 shrink-0 text-icon-muted" />
                <span dir="auto" className="truncate">
                  {channel.name}
                </span>
              </h1>
              {channel.repository === null || phone ? null : channel.repository.webUrl === null ? (
                <span dir="ltr" className="truncate text-xs text-muted-foreground">
                  {channel.repository.name}
                </span>
              ) : (
                <a
                  dir="ltr"
                  href={channel.repository.webUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="truncate text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                >
                  {channel.repository.name}
                </a>
              )}
            </>
          ) : (
            <h1 className="text-sm font-semibold">
              {view === "now" ? (
                <T context="team page that shows what is happening">Right now</T>
              ) : view === "customers" ? (
                <T>Customers</T>
              ) : view === "specialist" ? (
                <T context="the team's agents, each with a role">Specialists</T>
              ) : (
                <T context="the page where the team talks">Team</T>
              )}
            </h1>
          )}
        </div>
        <EnvironmentPicker environmentId={environmentId} />
        <div className="flex shrink-0 items-center gap-1">
          <HeaderAction
            label={gt`Search the team`}
            buttonRef={searchButton}
            onClick={() => setSearching(true)}
          >
            <SearchIcon />
          </HeaderAction>
          {channel ? (
            <HeaderAction
              label={knowledgeTitle}
              pressed={wide ? panelShown : sheetOpen}
              onClick={() => (wide ? setPanelShown(!panelShown) : setSheetOpen(true))}
            >
              <LightbulbIcon />
            </HeaderAction>
          ) : null}
        </div>
      </TeamHeader>
      <div className="flex min-h-0 min-w-0 flex-1">
        {phone && (channel || view) ? null : (
          <aside className="w-full shrink-0 md:w-56 md:border-e">
            <TeamChannelList
              channels={space.channels}
              members={space.members}
              activeId={channel?.id ?? null}
              view={view}
              specialist={search.specialist}
              needed={neededCount(now)}
              unread={unread}
              working={workingCounts(space.entries)}
              onNewChannel={newChannel}
            />
          </aside>
        )}
        {view === "now" ? <TeamNow now={now} channels={space.channels} /> : null}
        {view === "customers" ? <TeamCustomers /> : null}
        {view === "specialist" ? (
          <TeamSpecialistPage key={specialist?.id ?? "new"} specialist={specialist} />
        ) : null}
        {channel ? (
          <TeamChannelView
            key={channel.id}
            channel={channel}
            entries={entries}
            online={online}
            onlyChannel={space.channels.length === 1}
            focusId={search.entry}
            focusKey={String(focusKey)}
            onNewChannel={newChannel}
          />
        ) : null}
        {channel && wide && panelShown ? (
          <aside aria-label={knowledgeTitle} className="flex w-76 shrink-0 flex-col border-s">
            <h2 className="px-4 pt-3.5 text-sm font-semibold">{knowledgeTitle}</h2>
            <TeamKnowledgePanel channelId={channel.id} entries={entries} />
          </aside>
        ) : null}
      </div>
      {channel && !wide ? (
        <RightPanelSheet
          animationDurationMs={panelAnimations.durationMs}
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
        >
          <div className="flex items-center justify-between ps-4 pe-2 pt-2">
            <h2 className="text-sm font-semibold">{knowledgeTitle}</h2>
            <Button
              size="icon"
              variant="ghost"
              aria-label={gt({ context: "button, closes the panel" })`Close`}
              onClick={() => setSheetOpen(false)}
            >
              <XIcon />
            </Button>
          </div>
          <TeamKnowledgePanel channelId={channel.id} entries={entries} />
        </RightPanelSheet>
      ) : null}
      <NewChannelDialog
        open={creating}
        onOpenChange={setCreating}
        channels={space.channels}
        onCreated={(created) => {
          setCreating(false);
          void navigate({
            to: "/team",
            search: { env: environmentId, channel: created.name },
          });
        }}
      />
      <TeamSearchDialog
        open={searching}
        onOpenChange={setSearching}
        returnFocus={searchButton}
        channels={space.channels}
        onPick={openEntry}
      />
    </TeamContext>
  );
}

function TeamSpaceLoader({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const { space, loading, error, online, canWrite } = useTeamSpace(environmentId);
  if (loading) return <TeamLoading />;
  if (space === null) return <TeamUnavailable error={error} />;
  return (
    <TeamSpaceView
      environmentId={environmentId}
      space={space}
      online={online}
      canWrite={canWrite}
    />
  );
}

export function TeamPage() {
  const search = useSearch({ from: "/_chat/team" });
  const ids = useTeamEnvironmentIds();
  const starting = useTeamStarting();
  const environmentId = ids.find((id) => id === search.env) ?? ids[0];
  if (environmentId === undefined && !starting) return <Navigate to="/" replace />;
  return (
    <SidebarInset
      {...workspaceAreaProps("team", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      {environmentId === undefined ? (
        <TeamLoading />
      ) : (
        <TeamSpaceLoader key={environmentId} environmentId={environmentId} />
      )}
    </SidebarInset>
  );
}
