import type {
  TeamChannelId,
  TeamRoutine,
  TeamRoutineSchedule,
  TeamSpecialist,
} from "@t3tools/contracts/teamSpace";
import { weekdayShortLabel } from "@t3tools/client-runtime/weekday-label";
import { T, useGT, useLocale, useMessages, Var } from "gt-react";
import { PlusIcon, TriangleAlertIcon } from "lucide-react";
import { useId, useState } from "react";

import { useClientSettings } from "../../hooks/useSettings";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { scheduleLabel } from "../settings/scheduledTasksSettings.logic";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Textarea } from "../ui/textarea";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { useTeamContext } from "./teamContext";
import { reportFailure } from "./TeamEntryMenu";
import { teamFailure } from "./teamErrors";
import { PanelSection } from "./TeamKnowledgePanel";
import { TeamTime } from "./TeamTime";

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];
const FIRST_SCHEDULE: TeamRoutineSchedule = { timeOfDay: "09:00", weekdays: [1, 2, 3, 4, 5] };

function RoutineForm({
  specialist,
  routine,
  onDone,
}: {
  readonly specialist: TeamSpecialist;
  readonly routine: TeamRoutine | null;
  readonly onDone: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const id = useId();
  const locale = useLocale();
  const { environmentId, canWrite, channels } = useTeamContext();
  const save = useAtomCommand(serverEnvironment.saveTeamRoutine);
  const firstChannel = channels.find(({ repository }) => repository !== null) ?? channels[0]!;
  const [request, setRequest] = useState(routine?.request ?? "");
  const [channelId, setChannelId] = useState(routine?.channelId ?? firstChannel.id);
  const [schedule, setSchedule] = useState(routine?.schedule ?? FIRST_SCHEDULE);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="mx-2 space-y-3 rounded-lg border p-3"
      onSubmit={async (event) => {
        event.preventDefault();
        setSaving(true);
        const result = await save({
          environmentId,
          input: {
            id: routine?.id ?? null,
            specialistId: specialist.id,
            channelId,
            request: request.trim(),
            schedule,
          },
        });
        setSaving(false);
        const failure = teamFailure(result, m);
        setError(failure);
        if (failure === null) onDone();
      }}
    >
      <Textarea
        autoFocus
        rows={2}
        value={request}
        aria-label={gt`What it should do each time`}
        placeholder={gt`What it should do each time`}
        onChange={(event) => setRequest(event.target.value)}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Select
          value={channelId}
          onValueChange={(next) => {
            if (next !== null) setChannelId(next as TeamChannelId);
          }}
        >
          <SelectTrigger size="sm" className="w-auto min-w-32" aria-label={gt`Project`}>
            <SelectValue>{`#${channels.find((one) => one.id === channelId)?.name ?? ""}`}</SelectValue>
          </SelectTrigger>
          <SelectPopup>
            {channels.map((one) => (
              <SelectItem key={one.id} value={one.id}>
                {`#${one.name}`}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
        <span className="flex items-center gap-2">
          <Label htmlFor={`${id}-time`}>
            <T>Run at</T>
          </Label>
          <Input
            id={`${id}-time`}
            type="time"
            nativeInput
            required
            className="w-32"
            value={schedule.timeOfDay}
            onChange={(event) => setSchedule({ ...schedule, timeOfDay: event.target.value })}
          />
        </span>
        <ToggleGroup
          multiple
          variant="outline"
          size="sm"
          aria-label={gt`Days to run`}
          value={schedule.weekdays.map(String)}
          onValueChange={(values) => {
            if (values.length > 0) setSchedule({ ...schedule, weekdays: values.map(Number) });
          }}
        >
          {WEEKDAYS.map((day) => (
            <Toggle key={day} value={String(day)} aria-label={weekdayShortLabel(day, locale)}>
              {weekdayShortLabel(day, locale)}
            </Toggle>
          ))}
        </ToggleGroup>
      </div>
      <p className="text-xs text-muted-foreground">
        <T>It runs on your computer with your account, if codyAP is open at that time.</T>
      </p>
      {error === null ? null : (
        <p role="alert" className="text-xs text-destructive-foreground">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-1.5">
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          <T context="button, closes the box without sending">Cancel</T>
        </Button>
        <Button
          type="submit"
          size="sm"
          disabled={!canWrite || saving || request.trim() === "" || schedule.timeOfDay === ""}
        >
          <T>Save routine</T>
        </Button>
      </div>
    </form>
  );
}

export function RoutineFailure({ failure }: { readonly failure: string }) {
  return (
    <span className="flex items-start gap-1.5 text-xs text-destructive-foreground">
      <TriangleAlertIcon aria-hidden className="mt-px size-3.5 shrink-0" />
      <span className="wrap-anywhere">
        <T>
          It did not start last time: <Var>{failure}</Var>
        </T>
      </span>
    </span>
  );
}

function RoutineRow({
  specialist,
  routine,
}: {
  readonly specialist: TeamSpecialist;
  readonly routine: TeamRoutine;
}) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const { environmentId, me, canWrite, channels } = useTeamContext();
  const remove = useAtomCommand(serverEnvironment.removeTeamRoutine);
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <li>
        <RoutineForm specialist={specialist} routine={routine} onDone={() => setEditing(false)} />
      </li>
    );
  }
  const when = scheduleLabel(
    { type: "fixed_time", ...routine.schedule },
    timestampFormat,
    undefined,
    null,
    m,
    locale,
  );
  return (
    <li className="rounded-md px-2 py-1.5 text-sm hover:bg-accent/40">
      <p dir="auto" className="whitespace-pre-wrap wrap-anywhere">
        {routine.request}
      </p>
      {routine.failure === null ? null : <RoutineFailure failure={routine.failure} />}
      <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        <span>{when}</span>
        <bdi>#{channels.find(({ id }) => id === routine.channelId)?.name}</bdi>
        <span dir="auto">
          <T>
            With <Var>{routine.owner}</Var>'s account
          </T>
        </span>
        {routine.lastRunAt === null ? null : (
          <span className="inline-flex gap-1">
            <T context="followed by when a routine last ran">Last run</T>
            <TeamTime at={routine.lastRunAt} withDate />
          </span>
        )}
        <span className="ms-auto flex">
          {routine.owner === me ? (
            <Button
              size="xs"
              variant="ghost-muted"
              disabled={!canWrite}
              onClick={() => setEditing(true)}
            >
              <T context="button, changes a routine">Edit</T>
            </Button>
          ) : null}
          <Button
            size="xs"
            variant="ghost-destructive"
            disabled={!canWrite}
            onClick={async () => {
              const result = await remove({ environmentId, input: { id: routine.id } });
              reportFailure(gt`Could not delete it`, teamFailure(result, m));
            }}
          >
            <T context="button, deletes a routine">Delete</T>
          </Button>
        </span>
      </div>
    </li>
  );
}

export function TeamRoutines({ specialist }: { readonly specialist: TeamSpecialist }) {
  const { routines, canWrite } = useTeamContext();
  const [adding, setAdding] = useState(false);
  const own = routines.filter(({ specialistId }) => specialistId === specialist.id);
  return (
    <PanelSection
      title={<T context="work that repeats on a schedule">Routines</T>}
      count={own.length}
    >
      {own.length === 0 && !adding ? (
        <p className="px-2 pb-2 text-xs text-muted-foreground">
          <T>Work it repeats by itself on the days you pick.</T>
        </p>
      ) : null}
      {own.length > 0 && !specialist.active ? (
        <p className="px-2 pb-2 text-xs text-warning-foreground">
          <T>Paused while it does not work on its own.</T>
        </p>
      ) : null}
      <ul className="space-y-1">
        {own.map((routine) => (
          <RoutineRow key={routine.id} specialist={specialist} routine={routine} />
        ))}
      </ul>
      {adding ? (
        <RoutineForm specialist={specialist} routine={null} onDone={() => setAdding(false)} />
      ) : (
        <div className="px-2 pt-1">
          <Button size="sm" variant="outline" disabled={!canWrite} onClick={() => setAdding(true)}>
            <PlusIcon />
            <T>Add a routine</T>
          </Button>
        </div>
      )}
    </PanelSection>
  );
}
