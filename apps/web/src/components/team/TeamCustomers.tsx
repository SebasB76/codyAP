import type { TeamCustomer } from "@t3tools/contracts/teamSpace";
import { T, useGT, useMessages } from "gt-react";
import { PlusIcon, StoreIcon } from "lucide-react";
import { useState } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useFormattingLocale } from "../../i18n/I18nProvider";
import { cn } from "../../lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "../ui/empty";
import { ScrollArea } from "../ui/scroll-area";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { byNextStep, isDue, localDay } from "./team.logic";
import { useTeamContext } from "./teamContext";
import { TeamCustomerDialog } from "./TeamCustomerDialog";
import { stageLabel } from "./teamCustomerStages";

const EVERY_CHANNEL = "";

const STAGE_BADGE = {
  lead: "outline",
  contacted: "info",
  interested: "warning",
  won: "success",
  lost: "secondary",
} as const;

function useDayLabel(day: string) {
  const locale = useFormattingLocale();
  const [year, month, date] = day.split("-").map(Number);
  return new Intl.DateTimeFormat(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(new Date(year!, month! - 1, date));
}

function NextStepDay({ day, due }: { readonly day: string; readonly due: boolean }) {
  return (
    <time
      dateTime={day}
      className={cn("shrink-0 tabular-nums", due && "font-medium text-warning-foreground")}
    >
      {useDayLabel(day)}
    </time>
  );
}

export function CustomerRow({
  customer,
  showsChannel,
}: {
  readonly customer: TeamCustomer;
  readonly showsChannel: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const { channels } = useTeamContext();
  const today = localDay(new Date(useNowMinute()));
  const [editing, setEditing] = useState(false);
  const { name, stage, place, nextStep, nextStepOn, nextStepBy, objection } = customer;
  const channel = channels.find(({ id }) => id === customer.channelId);
  return (
    <li>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={gt`Open ${{ name }}`}
        onClick={() => setEditing(true)}
        className="flex w-full cursor-pointer flex-col gap-1 rounded-lg px-3 py-2.5 text-start text-sm outline-none hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span className="flex w-full min-w-0 items-center gap-2">
          <span dir="auto" className="min-w-0 truncate font-medium">
            {name}
          </span>
          <Badge variant={STAGE_BADGE[stage]}>{stageLabel(stage, m)}</Badge>
          <span dir="auto" className="ms-auto min-w-0 truncate text-xs text-muted-foreground">
            {showsChannel && channel !== undefined ? `#${channel.name}` : place}
          </span>
        </span>
        {nextStep === null ? null : (
          <span className="flex w-full min-w-0 items-baseline gap-2 text-xs text-muted-foreground">
            {nextStepOn === null ? null : (
              <NextStepDay day={nextStepOn} due={isDue(customer, today)} />
            )}
            <span dir="auto" className="min-w-0 truncate text-foreground">
              {nextStep}
            </span>
            {nextStepBy === null ? null : (
              <span dir="auto" className="shrink-0">
                {nextStepBy}
              </span>
            )}
          </span>
        )}
        {objection === null ? null : (
          <span dir="auto" className="w-full truncate text-xs text-muted-foreground">
            {gt`Objection: ${{ objection }}`}
          </span>
        )}
      </button>
      <TeamCustomerDialog
        open={editing}
        onOpenChange={setEditing}
        customer={customer}
        channelId={customer.channelId}
      />
    </li>
  );
}

export function TeamCustomers() {
  const gt = useGT();
  const { customers, channels, canWrite } = useTeamContext();
  const [channelId, setChannelId] = useState<string>(EVERY_CHANNEL);
  const [adding, setAdding] = useState(false);
  const picked = channels.find(({ id }) => id === channelId);
  const shown = byNextStep(
    customers.filter((customer) => picked === undefined || customer.channelId === picked.id),
  );
  const first = channels.find(({ repository }) => repository !== null) ?? channels[0];
  const target = picked ?? first;
  const everyChannel = gt`Every project`;
  const add = (
    <Button size="sm" disabled={!canWrite} onClick={() => setAdding(true)}>
      <PlusIcon />
      <T>Add a customer</T>
    </Button>
  );
  return (
    <ScrollArea className="min-h-0 flex-1">
      <section
        aria-label={gt`Customers`}
        className="mx-auto w-full max-w-(--chat-content-max-width) px-2 pt-4 pb-10"
      >
        <div className="mb-3 flex items-center justify-between gap-2 px-1">
          <Select value={channelId} onValueChange={(next) => setChannelId(next ?? EVERY_CHANNEL)}>
            <SelectTrigger size="sm" className="w-auto min-w-40" aria-label={gt`Project`}>
              <SelectValue>{picked === undefined ? everyChannel : `#${picked.name}`}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              <SelectItem value={EVERY_CHANNEL}>{everyChannel}</SelectItem>
              {channels.map(({ id, name }) => (
                <SelectItem key={id} value={id}>
                  {`#${name}`}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
          {shown.length === 0 ? null : add}
        </div>
        {shown.length === 0 ? (
          <Empty size="compact" className="flex-none">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <StoreIcon />
              </EmptyMedia>
              <EmptyTitle>
                <T>No customers yet</T>
              </EmptyTitle>
              <EmptyDescription>
                <T>
                  Add the first one, or ask Sales to find some. It reads this list before every
                  visit.
                </T>
              </EmptyDescription>
            </EmptyHeader>
            {add}
          </Empty>
        ) : (
          <ul className="divide-y">
            {shown.map((customer) => (
              <CustomerRow
                key={customer.id}
                customer={customer}
                showsChannel={picked === undefined}
              />
            ))}
          </ul>
        )}
        {target === undefined ? null : (
          <TeamCustomerDialog
            open={adding}
            onOpenChange={setAdding}
            customer={null}
            channelId={target.id}
          />
        )}
      </section>
    </ScrollArea>
  );
}
